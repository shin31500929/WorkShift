// 画面に依存しないルール（日付・期限の赤さ・ミツバチの元気・絞り込み）。
// 通常の <script> とテスト用の require() の両方で使えるようにしている。
(function (root) {
  'use strict';

  const DONE = 'done';
  const MAX_LEVEL = 5;
  // 手をつけていない日数がこの値に届くたびに、1段階ずつしぼむ
  const WILT_DAYS = [2, 4, 7, 14];

  const pad = (n) => String(n).padStart(2, '0');

  function dayKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function dayNumber(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  }

  function daysBetween(from, to) {
    return dayNumber(to) - dayNumber(from);
  }

  /** 期限の近さ。0 = 余裕あり・期限なし 〜 5 = 期限切れ */
  function heat(due, today) {
    if (!due) return 0;
    const left = daysBetween(today, due);
    if (left < 0) return 5;
    if (left <= 1) return 4;
    if (left <= 3) return 3;
    if (left <= 7) return 2;
    if (left <= 14) return 1;
    return 0;
  }

  function dueText(due, today) {
    const left = daysBetween(today, due);
    if (left < 0) return `${-left}日過ぎています`;
    if (left === 0) return '今日まで';
    if (left === 1) return '明日まで';
    return `あと${left}日`;
  }

  /** bee = { level: 最後に手をつけた時点の段階, day: その日 | null } */
  function beeLevel(bee, today) {
    if (!bee.day) return bee.level;
    const idle = daysBetween(bee.day, today);
    const drops = WILT_DAYS.filter((d) => idle >= d).length;
    return Math.max(1, bee.level - drops);
  }

  /** 手をつけると1段階回復する。回復は1日1回まで */
  function careBee(bee, today) {
    if (bee.day === today) return bee;
    return { level: Math.min(MAX_LEVEL, beeLevel(bee, today) + 1), day: today };
  }

  const isDone = (task) => task.labels.includes(DONE);

  /** タスクごとのミツバチ。記録がない古いデータは、最後に手をつけた日に元気だったとみなす */
  const taskBee = (task) => task.bee || { level: MAX_LEVEL, day: task.touched };

  /** 完了したタスクのミツバチは、やりきったので元気なまま */
  const taskBeeLevel = (task, today) => (isDone(task) ? MAX_LEVEL : beeLevel(taskBee(task), today));

  /** タスクに手をつけたときに書き換わる項目 */
  const careTask = (task, today) => ({ touched: today, bee: careBee(taskBee(task), today) });

  /** 選んだラベルがすべて付いたタスク。完了済みは「完了」を選んだときだけ出す */
  function visibleTasks(tasks, filter) {
    return tasks
      .filter((t) => isDone(t) === filter.includes(DONE))
      .filter((t) => filter.every((id) => t.labels.includes(id)))
      .sort((a, b) => {
        if (a.due !== b.due) {
          if (!a.due) return 1;
          if (!b.due) return -1;
          return a.due < b.due ? -1 : 1;
        }
        return a.createdAt - b.createdAt;
      });
  }

  /** 完了した日。記録がない古いデータは最後に手をつけた日で代用する */
  const doneDay = (task) => (task.doneAt ? dayKey(new Date(task.doneAt)) : task.touched);

  /** 完了済みタスクを、完了した日時の新しい順に返す */
  function doneTasks(tasks, filter) {
    const time = (t) => t.doneAt || new Date(`${t.touched}T00:00`).getTime();
    return visibleTasks(tasks, [...filter, DONE]).sort((a, b) => time(b) - time(a));
  }

  /** 日曜始まりの月表示に必要な日付（週単位で過不足なし） */
  function monthDays(year, month) {
    const lead = new Date(year, month, 1).getDay();
    const count = new Date(year, month + 1, 0).getDate();
    const cells = Math.ceil((lead + count) / 7) * 7;
    return Array.from({ length: cells }, (_, i) => dayKey(new Date(year, month, 1 - lead + i)));
  }

  // ---- 繰り返し ----

  /** 次の期限。前の期限より後で、今日以降のいちばん早い日。さぼった分はためずに飛ばす */
  function nextDue(due, repeat, today) {
    if (repeat.every !== 'month') {
      const step = repeat.every === 'week' ? 7 : 1;
      const steps = Math.max(1, Math.ceil(daysBetween(due, today) / step));
      return new Date((dayNumber(due) + steps * step) * 86400000).toISOString().slice(0, 10);
    }
    const [y, m] = due.split('-').map(Number);
    for (let i = 0; ; i += 1) {
      // 31日の繰り返しは、短い月ではその月の末日にし、次の長い月で31日に戻す
      const last = new Date(y, m + i + 1, 0).getDate();
      const next = dayKey(new Date(y, m + i, Math.min(repeat.day, last)));
      if (next >= today) return next;
    }
  }

  /** 完了したタスクの次の回。同じ回は同じ id になるので、2台で完了しても重複しない */
  function nextTask(task, today, now) {
    const due = nextDue(task.due, task.repeat, today);
    return {
      ...task, id: `${task.id.split('@')[0]}@${due}`, due, labels: task.labels.filter((id) => id !== DONE),
      touched: today, createdAt: now, doneAt: null, bee: null,
    };
  }

  /** before から after への変更で、完了したら次の回を足し、完了を取り消したら手つかずの次の回を消す */
  function followRepeat(tasks, before, after, today, now) {
    const ended = (t) => Boolean(t && t.repeat && isDone(t));
    if (ended(after) && !ended(before)) {
      const next = nextTask(after, today, now);
      return tasks.some((t) => t.id === next.id) ? tasks : [...tasks, next];
    }
    if (ended(before) && !isDone(after)) {
      const next = nextTask(before, doneDay(before), 0);
      const key = (t) => JSON.stringify([t.id, t.title, t.content, t.scope, t.place, t.labels, t.repeat, t.touched]);
      return tasks.filter((t) => isDone(t) || key(t) !== key(next));
    }
    return tasks;
  }

  /** 毎日のやることの明日以降の分。当日になるまでリストには出さない */
  const isWaiting = (task, today) => Boolean(task.repeat) && task.repeat.every === 'day' && !isDone(task) && task.due > today;

  // ---- 保存データの検証・変更時刻・結合（バックアップと同期で使う） ----

  const TOMBSTONE_MS = 180 * 86400000;
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const time = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
  const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && new Date(`${v}T00:00Z`).toJSON()?.slice(0, 10) === v;

  function cleanBee(bee) {
    if (!isObject(bee) || !(bee.level >= 1 && bee.level <= MAX_LEVEL)) return null;
    return { level: Math.round(bee.level), day: isDay(bee.day) ? bee.day : null };
  }

  function cleanRepeat(repeat, due) {
    if (!isObject(repeat) || !isDay(due) || !['day', 'week', 'month'].includes(repeat.every)) return null;
    if (repeat.every !== 'month') return { every: repeat.every };
    const { day } = repeat;
    return { every: 'month', day: Number.isInteger(day) && day >= 1 && day <= 31 ? day : Number(due.slice(8)) };
  }

  function uniqueById(list) {
    return [...new Map(list.map((x) => [x.id, x])).values()];
  }

  /** 外から来たデータを決まった形にそろえる。WorkShift のデータでなければ null */
  function normalize(data) {
    if (!isObject(data) || !Array.isArray(data.tasks) || !Array.isArray(data.labels)) return null;

    const labels = uniqueById(data.labels.filter((l) => isObject(l) && isId(l.id) && text(l.name, 20)).map((l) => ({
      id: l.id,
      name: text(l.name, 20),
      color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : '#5b6b7d',
      updated: time(l.updated),
    })));
    if (!labels.some((l) => l.id === DONE)) labels.unshift({ id: DONE, name: '完了', color: '#4b8b1d', updated: 0 });
    const known = new Set(labels.map((l) => l.id));

    const tasks = uniqueById(data.tasks.filter((t) => isObject(t) && isId(t.id) && text(t.title, 100)).map((t) => ({
      id: t.id,
      title: text(t.title, 100),
      content: text(t.content, 2000),
      scope: text(t.scope, 200),
      place: text(t.place, 500),
      due: isDay(t.due) ? t.due : '',
      repeat: cleanRepeat(t.repeat, t.due),
      labels: Array.isArray(t.labels) ? [...new Set(t.labels)].filter((id) => known.has(id)) : [],
      touched: isDay(t.touched) ? t.touched : dayKey(new Date(time(t.createdAt) || Date.now())),
      createdAt: time(t.createdAt),
      doneAt: time(t.doneAt) || null,
      bee: cleanBee(t.bee),
      updated: time(t.updated),
    })));

    const deleted = {};
    if (isObject(data.deleted)) {
      for (const [id, at] of Object.entries(data.deleted)) if (isId(id) && time(at)) deleted[id] = at;
    }
    const bee = cleanBee(data.bee) || { level: 4, day: null };
    return { tasks, labels, bee: { ...bee, updated: time(data.bee && data.bee.updated) }, deleted };
  }

  /** prev から next への変更に時刻を付け、消えたものを deleted に記録する */
  function stamp(prev, changed, now) {
    const next = normalize(changed);
    const same = (a, b) => JSON.stringify({ ...a, updated: 0 }) === JSON.stringify({ ...b, updated: 0 });
    const deleted = { ...prev.deleted };
    const mark = (before, after) => {
      const old = new Map(before.map((x) => [x.id, x]));
      const kept = after.map((x) => {
        const was = old.get(x.id);
        old.delete(x.id);
        if (was && same(was, x)) return was;
        const at = Math.max(now, (was ? was.updated : 0) + 1, (deleted[x.id] || 0) + 1);
        delete deleted[x.id];
        return { ...x, updated: at };
      });
      for (const [id, was] of old) deleted[id] = Math.max(now, was.updated + 1);
      return kept;
    };
    const tasks = mark(prev.tasks, next.tasks);
    const labels = mark(prev.labels, next.labels);
    const bee = same(prev.bee, next.bee) ? prev.bee
      : { ...next.bee, updated: Math.max(now, (prev.bee.updated || 0) + 1) };
    for (const id of Object.keys(deleted)) if (now - deleted[id] > TOMBSTONE_MS) delete deleted[id];
    return normalize({ tasks, labels, bee, deleted });
  }

  /** 2台分のデータを結合する。同じものは新しい変更を優先し、並びは remote に合わせる */
  function merge(local, remote) {
    const deleted = { ...remote.deleted };
    for (const [id, at] of Object.entries(local.deleted)) deleted[id] = Math.max(at, deleted[id] || 0);
    const join = (mine, theirs) => {
      const all = new Map(theirs.map((x) => [x.id, x]));
      for (const x of mine) if (!all.has(x.id) || x.updated > all.get(x.id).updated) all.set(x.id, x);
      return [...all.values()].filter((x) => {
        if (deleted[x.id] === undefined) return true;
        if (deleted[x.id] >= x.updated) return false;
        delete deleted[x.id];
        return true;
      });
    };
    return normalize({
      tasks: join(local.tasks, remote.tasks),
      labels: join(local.labels, remote.labels),
      bee: local.bee.updated > remote.bee.updated ? local.bee : remote.bee,
      deleted,
    });
  }

  /** 書き出す内容。ミツバチの状態は含めない */
  const backup = (state) => ({
    tasks: state.tasks.map(({ bee, touched, ...task }) => task),
    labels: state.labels,
  });

  /** バックアップに置き換える。ミツバチは今のまま、増えたタスクのミツバチは元気な状態から始める */
  function restore(state, incoming, today) {
    const current = new Map(state.tasks.map((t) => [t.id, t]));
    const tasks = incoming.tasks.map((t) => {
      const { bee, touched } = current.get(t.id) || { bee: null, touched: today };
      return { ...t, bee, touched };
    });
    return { tasks, labels: incoming.labels, bee: state.bee };
  }

  const api = {
    nextDue, followRepeat, isWaiting,
    normalize, stamp, merge, backup, restore,
    DONE, MAX_LEVEL, WILT_DAYS, dayKey, daysBetween, heat, dueText,
    beeLevel, careBee, isDone, taskBeeLevel, careTask, doneDay, doneTasks, visibleTasks, monthDays,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(globalThis);
