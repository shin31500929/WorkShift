(function () {
  'use strict';

  const L = globalThis.Logic;
  const Bee = globalThis.Bee;
  const KEY = 'workshift.v1';
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  // 赤は期限の色なので、ラベルには使わない
  const COLORS = [
    ['#2f6fde', '青'], ['#0f8a7e', '青緑'], ['#4b8b1d', '緑'],
    ['#a8730a', '黄土'], ['#7a52c7', '紫'], ['#5b6b7d', '灰'],
  ];
  const REPEATS = { day: '毎日', week: '毎週', month: '毎月' };
  const DEFAULT_LABELS = [
    { id: L.DONE, name: '完了', color: '#4b8b1d' },
    { id: 'important', name: '重要', color: '#a8730a' },
    { id: 'work', name: '仕事', color: '#2f6fde' },
    { id: 'school', name: '学校', color: '#7a52c7' },
  ];

  const $ = (id) => document.getElementById(id);

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  // ---- データ ----

  const emptyState = () => L.normalize({ tasks: [], labels: DEFAULT_LABELS });

  function load() {
    try {
      const data = L.normalize(JSON.parse(localStorage.getItem(KEY)));
      if (data) return data;
    } catch (e) {
      console.error('保存データを読み込めませんでした', e);
    }
    return emptyState();
  }

  let state = load();
  const now = new Date();
  const view = {
    tab: 'list',
    filter: [],
    year: now.getFullYear(),
    month: now.getMonth(),
    day: L.dayKey(now),
    selecting: false,
    selected: [],
  };
  const TABS = ['list', 'calendar', 'done'];
  const today = () => L.dayKey(new Date());

  /** 利用者の操作による変更。変更時刻を付けて保存し、ログイン中なら同期する */
  function commit(next) {
    const saved = store(L.stamp(state, next, Date.now()));
    sync.schedule();
    return saved;
  }

  function store(next) {
    state = next;
    $('toast').hidden = true; // 後の変更まで巻き戻さないよう、前の「元に戻す」は無効にする
    let saved = true;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.error(e);
      saved = false;
    }
    render();
    if (!saved) toast('保存できませんでした。ブラウザの空き容量や設定を確認してください。');
    return saved;
  }

  /** 変更を保存し、「元に戻す」付きで知らせる */
  function commitWithUndo(next, message) {
    const before = state;
    if (commit(next)) toast(message, () => commit(before));
  }

  const replaceTask = (id, patch) => state.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));

  function touchTask(task) {
    commitWithUndo({
      ...state,
      tasks: replaceTask(task.id, L.careTask(task, today())),
      bee: L.careBee(state.bee, today()),
    }, `「${task.title}」に手をつけました`);
  }

  /** タスクを書き換え、繰り返しなら次の回も用意する。next は新しくできた次の回 */
  function applyTask(before, after) {
    const known = state.tasks.some((t) => t.id === after.id);
    const base = known ? replaceTask(after.id, after) : [...state.tasks, after];
    const tasks = L.followRepeat(base, before, after, today(), Date.now());
    return { tasks, next: tasks.length > base.length ? tasks[tasks.length - 1] : null };
  }
  const nextText = (next) => (next ? `。次は${dateText(next.due)}です` : '');

  function toggleDone(task) {
    if (L.isDone(task)) {
      const { tasks } = applyTask(task, { ...task, labels: task.labels.filter((l) => l !== L.DONE), doneAt: null });
      commitWithUndo({ ...state, tasks }, `「${task.title}」を未完了に戻しました`);
    } else {
      const { tasks, next } = applyTask(task,
        { ...task, labels: [...task.labels, L.DONE], doneAt: Date.now(), ...L.careTask(task, today()) });
      commitWithUndo({ ...state, tasks, bee: L.careBee(state.bee, today()) },
        `「${task.title}」を完了しました${nextText(next)}`);
    }
  }

  /** 同名があればそれを返し、なければ作る */
  function createLabel(rawName, color) {
    const name = rawName.trim();
    if (!name) return null;
    const existing = state.labels.find((l) => l.name === name);
    if (existing) return { label: existing, created: false };
    const unused = COLORS.find(([c]) => !state.labels.some((l) => l.color === c));
    const fallback = unused || COLORS[state.labels.length % COLORS.length];
    const label = { id: newId(), name, color: color || fallback[0] };
    commit({ ...state, labels: [...state.labels, label] });
    return { label, created: true };
  }

  // crypto.randomUUID は http の LAN アクセスでは使えないため自前で作る
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---- お知らせ ----

  let toastTimer;
  function toast(message, undo) {
    clearTimeout(toastTimer);
    const box = $('toast');
    const hide = () => { box.hidden = true; };
    box.replaceChildren(
      h('span', {}, message),
      undo ? h('button', { type: 'button', onclick: () => { hide(); undo(); } }, '元に戻す') : '',
    );
    box.hidden = false;
    toastTimer = setTimeout(hide, 7000);
  }

  // ---- 表示 ----

  function dateText(key) {
    const [y, m, d] = key.split('-').map(Number);
    const week = WEEK[new Date(y, m - 1, d).getDay()];
    const year = y === new Date().getFullYear() ? '' : `${y}/`;
    return `${year}${m}/${d}(${week})`;
  }

  function renderBee() {
    const level = L.beeLevel(state.bee, today());
    const stage = Bee.STAGES[level];
    if ($('bee').dataset.level !== String(level)) {
      $('bee').innerHTML = Bee.svg(level);
      $('bee').dataset.level = level;
    }
    $('bee-name').textContent = stage.name;
    $('bee-line').textContent = stage.line;
    $('bee-meter').setAttribute('aria-label', `元気 5段階中${level}`);
    $('bee-meter').replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= level ? 'on' : '' })));

    const idle = state.bee.day ? L.daysBetween(state.bee.day, today()) : null;
    let hint;
    if (idle === null) hint = '最初のやることを追加すると、元気が1段階上がります。';
    else if (idle <= 0) hint = '今日はもう手をつけました。';
    else {
      hint = `最後に手をつけたのは${idle}日前です。`;
      if (level < L.MAX_LEVEL) hint += '今日どれか1つ進めると、1段階元気になります。';
    }
    $('bee-hint').textContent = hint;
  }

  function chip(label, pressed, onclick, key) {
    return h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(pressed),
      'data-key': key, style: { '--c': label.color }, onclick,
    }, label.name);
  }

  /** 「完了済み」タブでは「完了」での絞り込みに意味がないので外して扱う */
  const activeFilter = () => (view.tab === 'done' ? view.filter.filter((id) => id !== L.DONE) : view.filter);

  function renderFilters() {
    view.filter = view.filter.filter((id) => state.labels.some((l) => l.id === id));
    $('filters').replaceChildren(
      ...state.labels.filter((l) => view.tab !== 'done' || l.id !== L.DONE).map((label) => {
        const on = view.filter.includes(label.id);
        return chip(label, on, () => {
          view.filter = on ? view.filter.filter((id) => id !== label.id) : [...view.filter, label.id];
          render();
        }, `filter-${label.id}`);
      }),
    );
    $('clear-filter').hidden = !activeFilter().length;
  }

  function clearFilter() {
    view.filter = [];
    render();
  }

  function placeNode(place) {
    if (!/^https?:\/\/\S+$/i.test(place)) return place;
    return h('a', { href: place, target: '_blank', rel: 'noopener noreferrer' }, place);
  }

  function taskCard(task) {
    const done = L.isDone(task);
    const t = today();
    const touchedToday = task.touched === t;
    const idle = L.daysBetween(task.touched, t);
    const labels = state.labels.filter((l) => l.id !== L.DONE && task.labels.includes(l.id));

    const level = L.taskBeeLevel(task, t);
    const beeName = Bee.STAGES[level].name;
    const bee = h('div', {
      class: 'task-bee', role: 'img', title: beeName,
      'aria-label': `このタスクのミツバチ：${beeName}（5段階中${level}）`,
    });
    bee.innerHTML = Bee.svg(level);

    const picking = view.selecting;
    const chosen = picking && view.selected.includes(task.id);
    return h('li', {
      class: `task heat-${done ? 0 : L.heat(task.due, t)}${done ? ' is-done' : ''}${picking ? ' is-picking' : ''}${chosen ? ' is-chosen' : ''}`,
      // チェックボックスのクリックもここへ伝わるので、切り替えは1か所で行う
      onclick: picking ? (e) => { if (!e.target.closest('a')) toggleSelected(task.id); } : null,
    },
      picking ? h('input', {
        type: 'checkbox', class: 'pick', checked: chosen, 'data-key': `pick-${task.id}`,
        'aria-label': `「${task.title}」を選択`,
      }) : h('button', {
        type: 'button', class: 'check', 'aria-pressed': String(done), 'data-key': `check-${task.id}`,
        'aria-label': done ? `「${task.title}」を未完了に戻す` : `「${task.title}」を完了にする`,
        onclick: () => toggleDone(task),
      }),
      bee,
      h('div', { class: 'task-main' },
        h('div', { class: 'task-head' },
          h('h3', {}, picking ? h('span', { class: 'task-title' }, task.title) : h('button', {
            type: 'button', class: 'task-title', 'data-key': `edit-${task.id}`,
            'aria-label': `「${task.title}」を編集`, onclick: () => openTask(task),
          }, task.title)),
          task.due ? h('span', { class: 'due' },
            h('time', { datetime: task.due }, dateText(task.due)),
            done ? null : h('b', {}, L.dueText(task.due, t))) : null),
        h('p', { class: 'task-content' }, task.content),
        task.scope || task.place ? h('dl', { class: 'meta' },
          task.scope ? h('div', {}, h('dt', {}, '範囲'), h('dd', {}, task.scope)) : null,
          task.place ? h('div', {}, h('dt', {}, '提出場所'), h('dd', {}, placeNode(task.place))) : null) : null,
        h('div', { class: 'task-foot' },
          task.repeat ? h('span', {}, `↻ ${REPEATS[task.repeat.every]}`) : null,
          labels.map((l) => h('span', { class: 'tag', style: { '--c': l.color } }, l.name)),
          h('span', { class: 'care' },
            done ? h('span', {}, `${dateText(L.doneDay(task))}に完了`) : null,
            done ? null : idle >= 2 ? h('span', {}, `${idle}日手をつけていません`) : null,
            done || (picking && !touchedToday) ? null : touchedToday
              ? h('span', {}, '今日手をつけました')
              : h('button', {
                type: 'button', class: 'btn btn-small', 'data-key': `touch-${task.id}`,
                'aria-label': `「${task.title}」に手をつけた`, onclick: () => touchTask(task),
              }, '手をつけた'),
            picking ? null : h('button', {
              type: 'button', class: `btn btn-small${done ? '' : ' btn-done'}`, 'data-key': `done-${task.id}`,
              'aria-label': done ? `「${task.title}」を未完了に戻す` : `「${task.title}」を完了にする`,
              onclick: () => toggleDone(task),
            }, done ? '未完了に戻す' : '完了にする')))));
  }

  function setSelecting(on) {
    view.selecting = on;
    view.selected = [];
    render();
  }

  function toggleSelected(id) {
    view.selected = view.selected.includes(id)
      ? view.selected.filter((x) => x !== id)
      : [...view.selected, id];
    render();
  }

  const stopText = (tasks) => (tasks.some((t) => t.repeat && !L.isDone(t)) ? '繰り返しの次の回も出なくなります。' : '');

  function deleteSelected() {
    const targets = state.tasks.filter((t) => view.selected.includes(t.id));
    const ids = targets.map((t) => t.id);
    const rest = targets.length - 3;
    const names = targets.slice(0, 3).map((t) => `「${t.title}」`).join('') + (rest > 0 ? `ほか${rest}件` : '');
    confirmDelete(`${targets.length}件のやることを削除しますか？`, `${names}を削除します。${stopText(targets)}`, () => {
      view.selecting = false;
      commitWithUndo({ ...state, tasks: state.tasks.filter((t) => !ids.includes(t.id)) },
        `${targets.length}件のやることを削除しました`);
    });
  }

  /** tasks は今並べて見せているタスク。見えていないものは選択から外し、気づかず消すのを防ぐ */
  function selectBar(tasks) {
    view.selected = view.selected.filter((id) => tasks.some((t) => t.id === id));
    if (!tasks.length) return '';
    const button = (key, text, onclick, cls = '', disabled = false) =>
      h('button', { type: 'button', class: `btn btn-small ${cls}`, 'data-key': key, disabled, onclick }, text);
    if (!view.selecting) {
      return h('div', { class: 'select-bar' }, button('select-start', '選択', () => setSelecting(true)));
    }
    const count = view.selected.length;
    const all = count === tasks.length;
    return h('div', { class: 'select-bar is-on' },
      h('strong', {}, `${count}件を選択中`),
      button('select-all', all ? 'すべて解除' : 'すべて選択', () => {
        view.selected = all ? [] : tasks.map((t) => t.id);
        render();
      }),
      button('select-cancel', 'やめる', () => setSelecting(false)),
      button('select-delete', '削除', deleteSelected, 'btn-delete', !count));
  }

  function emptyMessage() {
    if (view.tab === 'done' && !activeFilter().length) {
      return h('div', { class: 'empty' }, h('p', {}, '完了したやることはまだありません。'));
    }
    if (!view.filter.length) {
      return h('div', { class: 'empty' },
        h('p', {}, state.tasks.length ? '残っているやることはありません。' : 'やることはまだありません。'),
        h('button', { type: 'button', class: 'btn btn-main', onclick: () => openTask() }, 'やることを追加'));
    }
    return h('div', { class: 'empty' },
      h('p', {}, '選んだラベルに当てはまるやることはありません。'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: clearFilter }, '絞り込みを解除'));
  }

  function renderList(all) {
    const tasks = all.filter((task) => !L.isWaiting(task, today()));
    const waiting = all.length - tasks.length;
    $(`panel-${view.tab}`).replaceChildren(
      selectBar(tasks),
      tasks.length ? h('ul', { class: 'tasks' }, tasks.map(taskCard)) : emptyMessage(),
      waiting ? h('p', { class: 'day-empty' }, `毎日のやることの次の回が${waiting}件あります。当日になるとここに出ます。`) : '');
  }

  function moveMonth(delta) {
    const d = new Date(view.year, view.month + delta, 1);
    view.year = d.getFullYear();
    view.month = d.getMonth();
    const t = today();
    const first = L.dayKey(d);
    view.day = t.slice(0, 7) === first.slice(0, 7) ? t : first;
    render();
  }

  function renderCalendar(tasks) {
    const t = today();
    const byDay = new Map();
    for (const task of tasks) {
      if (task.due) byDay.set(task.due, [...(byDay.get(task.due) || []), task]);
    }
    const noDue = tasks.filter((task) => !task.due).length;
    const monthKey = L.dayKey(new Date(view.year, view.month, 1)).slice(0, 7);

    const cells = L.monthDays(view.year, view.month).map((key) => {
      const items = byDay.get(key) || [];
      const classes = ['day'];
      if (!key.startsWith(monthKey)) classes.push('is-out');
      if (key === t) classes.push('is-today');
      return h('button', {
        type: 'button', class: classes.join(' '), 'data-key': `day-${key}`,
        'aria-pressed': String(key === view.day),
        'aria-label': `${dateText(key)}${key === t ? '、今日' : ''}、${items.length}件`,
        onclick: () => { view.day = key; render(); },
      },
      h('span', { class: 'day-num' }, String(Number(key.slice(8)))),
      items.slice(0, 3).map((task) =>
        h('span', { class: `event heat-${L.isDone(task) ? 0 : L.heat(task.due, t)}` }, task.title)),
      items.length > 3 ? h('span', { class: 'more' }, `ほか${items.length - 3}件`) : null);
    });

    const dayTasks = byDay.get(view.day) || [];
    $('panel-calendar').replaceChildren(
      h('div', { class: 'calendar' },
        h('div', { class: 'cal-head' },
          h('h2', { 'aria-live': 'polite' }, `${view.year}年${view.month + 1}月`),
          h('button', { type: 'button', class: 'btn btn-small', 'data-key': 'cal-today', onclick: () => {
            const d = new Date();
            Object.assign(view, { year: d.getFullYear(), month: d.getMonth(), day: L.dayKey(d) });
            render();
          } }, '今日'),
          h('button', { type: 'button', class: 'arrow', 'aria-label': '前の月', 'data-key': 'cal-prev', onclick: () => moveMonth(-1) }, '‹'),
          h('button', { type: 'button', class: 'arrow', 'aria-label': '次の月', 'data-key': 'cal-next', onclick: () => moveMonth(1) }, '›')),
        h('div', { class: 'week', 'aria-hidden': 'true' }, WEEK.map((w) => h('span', {}, w))),
        h('div', { class: 'days' }, cells)),
      h('div', { class: 'day-head' },
        h('h2', {}, dateText(view.day)),
        h('button', { type: 'button', class: 'btn btn-small', onclick: () => openTask(null, view.day) }, 'この日に追加')),
      selectBar(dayTasks),
      dayTasks.length
        ? h('ul', { class: 'tasks' }, dayTasks.map(taskCard))
        : h('p', { class: 'day-empty' }, 'この日が期限のやることはありません。'),
      noDue ? h('p', { class: 'day-empty' }, `期限のないやることが${noDue}件あります。リストで確認できます。`) : '');
  }

  function renderTabs() {
    for (const name of TABS) {
      const on = view.tab === name;
      $(`tab-${name}`).setAttribute('aria-selected', String(on));
      $(`tab-${name}`).tabIndex = on ? 0 : -1;
      $(`panel-${name}`).hidden = !on;
    }
  }

  function render() {
    // 作り直しでフォーカスが消えないよう、同じ部品か表示中のパネルへ戻す
    const active = document.activeElement;
    const key = active && active.dataset ? active.dataset.key : null;

    const tasks = view.tab === 'done'
      ? L.doneTasks(state.tasks, activeFilter())
      : L.visibleTasks(state.tasks, view.filter);
    renderBee();
    renderTabs();
    renderFilters();
    if (view.tab === 'calendar') renderCalendar(tasks);
    else renderList(tasks);

    if (key && !active.isConnected) {
      const again = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
      (again || $(`panel-${view.tab}`)).focus({ preventScroll: true });
    }
  }

  // ---- 削除の確認 ----

  let onConfirm = null;
  function confirmDelete(heading, text, action) {
    $('confirm-heading').textContent = heading;
    $('confirm-text').textContent = text;
    onConfirm = action;
    $('confirm-dialog').showModal();
  }
  $('confirm-ok').addEventListener('click', () => {
    $('confirm-dialog').close();
    onConfirm();
  });

  // ---- 入力フォーム ----

  const form = $('task-form');
  let editing = null;
  let picked = [];

  function renderFormLabels() {
    $('form-labels').replaceChildren(...state.labels.map((label) => {
      const on = picked.includes(label.id);
      return chip(label, on, () => {
        picked = on ? picked.filter((id) => id !== label.id) : [...picked, label.id];
        renderFormLabels();
        $('form-labels').querySelector(`[data-key="form-${CSS.escape(label.id)}"]`).focus();
      }, `form-${label.id}`);
    }));
  }

  function openTask(task, due) {
    editing = task || null;
    form.reset();
    for (const name of ['title', 'content', 'scope', 'place', 'due']) {
      form.elements[name].value = task ? task[name] : '';
      form.elements[name].setCustomValidity('');
    }
    if (due) form.elements.due.value = due;
    form.elements.repeat.value = task && task.repeat ? task.repeat.every : '';
    renderRepeatNote();
    picked = task ? [...task.labels] : [];
    $('task-heading').textContent = task ? 'やることを編集' : 'やることを追加';
    $('task-submit').textContent = task ? '保存' : '追加';
    $('task-delete').hidden = !task;
    renderFormLabels();
    $('task-dialog').showModal();
    form.elements.title.focus();
  }

  /** 毎月の繰り返しの日。期限を変えていなければ、31日などの元の日を引き継ぐ */
  function formRepeat() {
    const every = form.elements.repeat.value;
    const due = form.elements.due.value;
    if (!every || !due) return null;
    if (every !== 'month') return { every };
    const kept = editing && editing.due === due && editing.repeat && editing.repeat.day;
    return { every, day: kept || Number(due.slice(8)) };
  }

  function renderRepeatNote() {
    const repeat = formRepeat();
    $('repeat-note').hidden = !repeat;
    if (!repeat) return;
    const { due } = form.elements;
    const when = { day: '毎日', week: `毎週${WEEK[new Date(`${due.value}T00:00`).getDay()]}曜日`, month: `毎月${repeat.day}日` }[repeat.every];
    const short = repeat.day > 28 ? 'その日がない月は末日にします。' : '';
    $('repeat-note').textContent = `${when}が期限です。完了にすると、次の回が自動で出ます。${short}`;
  }
  form.elements.repeat.addEventListener('change', () => {
    if (form.elements.repeat.value && !form.elements.due.value) form.elements.due.value = today();
    form.elements.due.setCustomValidity('');
    renderRepeatNote();
  });
  form.elements.due.addEventListener('input', renderRepeatNote);

  for (const name of ['title', 'content', 'due']) {
    form.elements[name].addEventListener('input', (e) => e.target.setCustomValidity(''));
  }

  function addFormLabel() {
    const input = $('form-label-name');
    const result = createLabel(input.value);
    if (!result) return;
    if (!picked.includes(result.label.id)) picked = [...picked, result.label.id];
    input.value = '';
    renderFormLabels();
    input.focus();
  }
  $('form-label-add').addEventListener('click', addFormLabel);
  $('form-label-name').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    addFormLabel();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const values = {};
    for (const name of ['title', 'content', 'scope', 'place', 'due']) values[name] = form.elements[name].value.trim();
    for (const [name, text] of [['title', 'タイトル'], ['content', '内容']]) {
      if (!values[name]) {
        form.elements[name].setCustomValidity(`${text}を入力してください`);
        form.reportValidity();
        return;
      }
    }
    if (form.elements.repeat.value && !values.due) {
      form.elements.due.setCustomValidity('繰り返すときは期限を入れてください');
      form.reportValidity();
      return;
    }
    let doneAt = null;
    if (picked.includes(L.DONE)) doneAt = editing && L.isDone(editing) ? editing.doneAt : Date.now();
    const patch = { ...values, repeat: formRepeat(), labels: picked, doneAt, ...L.careTask(editing || { touched: today() }, today()) };
    // 編集中に別の端末で削除されていた場合は、追加し直す
    const { tasks, next } = applyTask(editing, { ...(editing || { id: newId(), createdAt: Date.now() }), ...patch });
    $('task-dialog').close();
    commitWithUndo({ ...state, tasks, bee: L.careBee(state.bee, today()) },
      `「${values.title}」を${editing ? '保存' : '追加'}しました${nextText(next)}`);
    // 通知の許可は、期限を付けた直後にだけ求める
    if (values.due) sync.ensurePush(true).catch(console.error);
  });

  $('task-delete').addEventListener('click', () => {
    const task = editing;
    confirmDelete('やることを削除しますか？', `「${task.title}」を削除します。${stopText([task])}`, () => {
      $('task-dialog').close();
      commitWithUndo({ ...state, tasks: state.tasks.filter((t) => t.id !== task.id) }, `「${task.title}」を削除しました`);
    });
  });

  // ---- ラベル管理 ----

  const labelForm = $('label-form');

  function renderLabelList() {
    $('label-list').replaceChildren(...state.labels.map((label) => {
      const count = state.tasks.filter((t) => t.labels.includes(label.id)).length;
      return h('li', {},
        h('span', { class: 'tag', style: { '--c': label.color } }, label.name),
        h('span', { class: 'count' }, `${count}件`),
        label.id === L.DONE
          ? h('span', { class: 'count' }, '削除できません')
          : h('button', {
            type: 'button', class: 'btn btn-small', 'aria-label': `ラベル「${label.name}」を削除`,
            onclick: () => confirmDelete('ラベルを削除しますか？',
              `「${label.name}」を削除します。${count ? `${count}件のやることからも外れます。` : ''}元には戻せません。`,
              () => deleteLabel(label)),
          }, '削除'));
    }));
  }

  function deleteLabel(label) {
    commit({
      ...state,
      labels: state.labels.filter((l) => l.id !== label.id),
    });
    renderLabelList();
    labelForm.elements.name.focus();
  }

  $('label-colors').append(...COLORS.map(([color, name], i) =>
    h('label', { style: { '--c': color } },
      h('input', { type: 'radio', name: 'color', value: color, checked: i === 0, 'aria-label': name }))));

  labelForm.elements.name.addEventListener('input', (e) => e.target.setCustomValidity(''));
  labelForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = labelForm.elements.name;
    const result = createLabel(input.value, labelForm.elements.color.value);
    if (!result || !result.created) {
      input.setCustomValidity(result ? '同じ名前のラベルがあります' : 'ラベルの名前を入力してください');
      input.reportValidity();
      return;
    }
    input.value = '';
    renderLabelList();
    input.focus();
  });

  // ---- 設定（同期・バックアップ） ----

  const STATUS = { idle: '', syncing: '同期中…', ok: '同期済み', offline: 'オフライン', error: '同期エラー' };

  const sync = createSync({ api: globalThis.WORKSHIFT_API, getState: () => state, applyState: store, onChange: renderSettings });

  function renderSettings() {
    const user = sync.user();
    const { status, message } = sync.state();
    $('sync-badge').textContent = user || status === 'error' ? STATUS[status] : '';
    $('guest').hidden = Boolean(user);
    $('account').hidden = !user;
    $('account-name').textContent = user ? user.name : '';
    $('sync-message').textContent = message || (user ? STATUS[status] : '');
  }

  /** 通信中はボタンを止め、結果を設定画面の中に表示する */
  async function run(button, messageBox, action, done = '') {
    button.disabled = true;
    messageBox.textContent = '';
    try {
      await action();
      messageBox.textContent = done;
    } catch (e) {
      messageBox.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  }

  $('login').addEventListener('click', (e) => run(e.currentTarget, $('sync-message'), sync.login));
  $('logout').addEventListener('click', (e) => run(e.target, $('sync-message'), sync.logout));
  $('account-delete').addEventListener('click', () => confirmDelete('アカウントを削除しますか？',
    'サーバーに保存したデータとログイン情報を削除します。元には戻せません。この端末のやることは残ります。',
    () => run($('account-delete'), $('sync-message'), sync.removeAccount)));

  $('export').addEventListener('click', () => {
    const file = JSON.stringify({ app: 'workshift', exportedAt: new Date().toISOString(), data: L.backup(state) }, null, 2);
    const url = URL.createObjectURL(new Blob([file], { type: 'application/json' }));
    h('a', { href: url, download: `workshift-${today()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    $('backup-message').textContent = `${state.tasks.length}件のやることを書き出しました。`;
  });

  let incoming = null;
  $('import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    incoming = null;
    try {
      const content = JSON.parse(await file.text());
      if (content && content.app === 'workshift') incoming = L.normalize(content.data);
    } catch (error) {
      console.error(error);
    }
    if (!incoming) {
      $('backup-message').textContent = 'WorkShiftのバックアップとして読み込めませんでした。書き出したJSONファイルを選んでください。';
      return;
    }
    $('backup-message').textContent = '';
    $('import-text').textContent = `バックアップには${incoming.tasks.length}件、今は${state.tasks.length}件のやることがあります。`;
    $('import-dialog').showModal();
  });

  function finishImport(next, message) {
    $('import-dialog').close();
    $('settings-dialog').close();
    commitWithUndo(next, message);
  }
  $('import-add').addEventListener('click', () => {
    const missing = (mine, theirs) => theirs.filter((x) => !mine.some((m) => m.id === x.id));
    const tasks = missing(state.tasks, L.restore(state, incoming, today()).tasks);
    finishImport({ ...state, tasks: [...state.tasks, ...tasks], labels: [...state.labels, ...missing(state.labels, incoming.labels)] },
      `${tasks.length}件のやることを追加しました`);
  });
  $('import-replace').addEventListener('click', () => finishImport(
    L.restore(state, incoming, today()), 'バックアップの内容に置き換えました'));

  // ---- 操作の登録 ----

  $('open-settings').addEventListener('click', () => {
    $('backup-message').textContent = '';
    renderSettings();
    $('settings-dialog').showModal();
  });

  $('open-new').addEventListener('click', () => openTask());
  $('clear-filter').addEventListener('click', clearFilter);
  $('open-labels').addEventListener('click', () => {
    labelForm.reset();
    renderLabelList();
    $('labels-dialog').showModal();
  });
  $('open-stages').addEventListener('click', () => {
    const level = L.beeLevel(state.bee, today());
    $('stages').replaceChildren(...[5, 4, 3, 2, 1].map((n) => {
      const art = h('div', {});
      art.innerHTML = Bee.svg(n);
      return h('li', { 'aria-current': n === level ? 'true' : null }, art,
        h('strong', {}, Bee.STAGES[n].name), n === level ? h('span', {}, 'いまここ') : null);
    }));
    $('stages-dialog').showModal();
  });
  document.querySelectorAll('[data-close]').forEach((b) =>
    b.addEventListener('click', () => b.closest('dialog').close()));

  const selectTab = (name) => { view.tab = name; setSelecting(false); };
  TABS.forEach((name, i) => {
    $(`tab-${name}`).addEventListener('click', () => selectTab(name));
    $(`tab-${name}`).addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const other = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
      selectTab(other);
      $(`tab-${other}`).focus();
    });
  });

  // 別タブでの変更と、開いたまま日付が変わった場合に追従する
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    state = load();
    $('toast').hidden = true; // 古い状態への「元に戻す」を防ぐ
    render();
  });
  let renderedDay = today();
  const checkDay = () => {
    if (renderedDay === today()) return;
    renderedDay = today();
    render();
  };
  document.addEventListener('visibilitychange', checkDay);
  setInterval(checkDay, 60000);

  // 表示している間は10秒ごとに、画面に戻ったときと通信が回復したときはすぐに、他の端末の変更を取り込む
  setInterval(() => { if (!document.hidden) sync.sync(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.sync(); });
  addEventListener('online', () => sync.sync());

  render();
  renderSettings();
  const ready = 'serviceWorker' in navigator && isSecureContext
    ? navigator.serviceWorker.register('sw.js').catch(console.error) : null;
  sync.finishLogin().then(async (returned) => {
    if (!returned) sync.sync();
    else toast(sync.state().message || 'ログインしました。やることは自動で同期されます。');
    await ready;
    await sync.ensurePush(); // 許可済みなら、ログインし直した端末も登録する
  }).catch(console.error);
})();
