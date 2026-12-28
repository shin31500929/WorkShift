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

  const api = {
    DONE, MAX_LEVEL, WILT_DAYS, dayKey, daysBetween, heat, dueText,
    beeLevel, careBee, isDone, taskBeeLevel, careTask, doneDay, doneTasks, visibleTasks, monthDays,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(globalThis);
