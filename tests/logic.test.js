const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const task = (id, over = {}) => ({ id, due: '', labels: [], createdAt: 0, ...over });
const ids = (list) => list.map((t) => t.id).join('');

test('期限が近いほど赤さの段階が上がる', () => {
  const today = '2026-12-28';
  const dues = ['', '2027-01-12', '2027-01-11', '2027-01-04', '2026-12-31', '2026-12-29', '2026-12-28', '2026-12-27'];
  assert.deepEqual(dues.map((d) => L.heat(d, today)), [0, 0, 1, 2, 3, 4, 4, 5]);
});

test('ミツバチは手をつけない日が続くと5段階でしぼむ', () => {
  const bee = { level: 5, day: '2026-12-01' };
  const at = (d) => L.beeLevel(bee, `2026-12-${d}`);
  assert.deepEqual(['01', '02', '03', '05', '08', '15', '31'].map(at), [5, 5, 4, 3, 2, 1, 1]);
});

test('手をつけると1日1段階ずつ回復する', () => {
  let bee = { level: 5, day: '2026-12-01' };
  bee = L.careBee(bee, '2026-12-20');
  assert.equal(bee.level, 2);
  assert.equal(L.careBee(bee, '2026-12-20').level, 2);
  for (const d of ['21', '22', '23', '24']) bee = L.careBee(bee, `2026-12-${d}`);
  assert.equal(bee.level, 5);
});

test('端末の日付が戻っても段階は壊れない', () => {
  assert.equal(L.beeLevel({ level: 3, day: '2026-12-10' }, '2026-12-01'), 3);
});

test('完了済みは「完了」で絞り込んだときだけ表示する', () => {
  const tasks = [task('a'), task('b', { labels: ['done'] }), task('c', { labels: ['done', 'x'] }), task('d', { labels: ['x'] })];
  assert.equal(ids(L.visibleTasks(tasks, [])), 'ad');
  assert.equal(ids(L.visibleTasks(tasks, ['x'])), 'd');
  assert.equal(ids(L.visibleTasks(tasks, ['done'])), 'bc');
  assert.equal(ids(L.visibleTasks(tasks, ['done', 'x'])), 'c');
});

test('タスクのミツバチはそのタスクの手のつけ方だけで変わる', () => {
  const idle = task('a', { touched: '2026-12-01' });
  assert.equal(L.taskBeeLevel(idle, '2026-12-01'), 5);
  assert.equal(L.taskBeeLevel(idle, '2026-12-08'), 2);
  const cared = { ...idle, ...L.careTask(idle, '2026-12-08') };
  assert.equal(L.taskBeeLevel(cared, '2026-12-08'), 3);
  assert.equal(cared.touched, '2026-12-08');
  assert.equal(L.taskBeeLevel({ ...idle, labels: ['done'] }, '2026-12-31'), 5);
});

test('完了済みは新しく完了した順に並び、ラベルでも絞り込める', () => {
  const at = (d) => new Date(2026, 11, d, 12).getTime();
  const tasks = [
    task('a', { labels: ['done'], doneAt: at(10), touched: '2026-12-10' }),
    task('b', { labels: ['done', 'x'], doneAt: at(20), touched: '2026-12-20' }),
    task('c', { labels: ['done'], touched: '2026-12-15' }),
    task('d'),
  ];
  assert.equal(ids(L.doneTasks(tasks, [])), 'bca');
  assert.equal(ids(L.doneTasks(tasks, ['x'])), 'b');
  assert.equal(L.doneDay(tasks[1]), '2026-12-20');
  assert.equal(L.doneDay(tasks[2]), '2026-12-15');
});

test('期限の近い順に並び、期限なしは最後', () => {
  const tasks = [task('a'), task('b', { due: '2027-01-02' }), task('c', { due: '2026-12-30' })];
  assert.equal(ids(L.visibleTasks(tasks, [])), 'cba');
});

test('カレンダーは日曜始まりで月全体を含む', () => {
  const days = L.monthDays(2026, 11);
  assert.equal(days[0], '2026-11-29');
  assert.equal(days.at(-1), '2027-01-02');
  assert.equal(L.monthDays(2026, 1).length, 28);
});

const state = (over = {}) => L.normalize({ tasks: [], labels: [], bee: { level: 4, day: null }, ...over });
const full = (id, updated, over = {}) => ({ id, title: id, touched: '2026-12-01', createdAt: 1, updated, ...over });

test('壊れたデータや他のファイルは受け付けず、余計な値は落とす', () => {
  for (const bad of [null, 1, [], {}, { tasks: [] }]) assert.equal(L.normalize(bad), null);
  const s = state({
    tasks: [null, { id: 'x' }, full('a', 1, { due: '2026-13-40', labels: ['none', 'done'], evil: 1 })],
    labels: [{ id: 'l', name: 'L', color: 'url(x)' }],
  });
  assert.equal(ids(s.tasks), 'a');
  assert.equal(s.tasks[0].due, '');
  assert.deepEqual(s.tasks[0].labels, ['done']);
  assert.equal('evil' in s.tasks[0], false);
  assert.equal(s.labels.find((l) => l.id === 'l').color, '#5b6b7d');
  assert.deepEqual(L.normalize(JSON.parse(JSON.stringify(s))), s);
});

test('別々の端末での追加・編集・削除が両方に反映される', () => {
  const base = state({ tasks: [full('a', 10), full('b', 10), full('c', 10)] });
  const phone = L.stamp(base, { ...base, tasks: [{ ...base.tasks[0], title: 'phone' }, base.tasks[1], base.tasks[2], full('p', 0)] }, 100);
  const pc = L.stamp(base, { ...base, tasks: [base.tasks[0], { ...base.tasks[1], title: 'pc' }] }, 200);
  const one = L.merge(phone, pc);
  const two = L.merge(pc, phone);
  const view = (s) => s.tasks.map((t) => t.title).sort();
  assert.deepEqual(view(one), ['p', 'pc', 'phone']);
  assert.deepEqual(view(two), view(one));
  // 一度そろえば、もう一度結合しても変わらない
  assert.equal(JSON.stringify(L.merge(L.merge(phone, one), one)), JSON.stringify(one));
});

test('同じタスクは後から変えたほうが勝ち、削除後の編集は残る', () => {
  const base = state({ tasks: [full('a', 10)] });
  const edit = (title, at) => L.stamp(base, { ...base, tasks: [{ ...base.tasks[0], title }] }, at);
  assert.equal(L.merge(edit('old', 100), edit('new', 200)).tasks[0].title, 'new');
  const removed = L.stamp(base, { ...base, tasks: [] }, 150);
  assert.equal(L.merge(edit('old', 100), removed).tasks.length, 0);
  assert.equal(L.merge(edit('new', 200), removed).tasks[0].title, 'new');
});

test('削除を元に戻すと、同期先でも復活する', () => {
  const base = state({ tasks: [full('a', 10)] });
  const removed = L.stamp(base, { ...base, tasks: [] }, 100);
  const undone = L.stamp(removed, base, 100);
  assert.equal(L.merge(undone, removed).tasks.length, 1);
});

test('書き出しにミツバチを含めず、読み込んでも今のミツバチを変えない', () => {
  const task = (id, over) => ({ id, title: id, labels: ['done'], touched: '2026-01-01', bee: { level: 2, day: '2026-01-01' }, ...over });
  const before = state({ tasks: [task('a'), task('b')], bee: { level: 3, day: '2026-01-05' } });
  const file = JSON.parse(JSON.stringify(L.backup(before)));
  assert.doesNotMatch(JSON.stringify(file), /bee|touched/);
  // 以前の形式(ミツバチ入り)のファイルでも同じ
  for (const data of [file, before]) {
    const now = { ...before, tasks: [before.tasks[0]], bee: { level: 5, day: '2026-02-01', updated: 0 } };
    const next = L.restore(now, L.normalize(data), '2026-02-02');
    assert.deepEqual(next.bee, now.bee);
    assert.deepEqual(next.tasks[0].bee, before.tasks[0].bee);
    assert.equal(next.tasks[0].touched, '2026-01-01');
    assert.equal(L.taskBeeLevel({ ...next.tasks[1], labels: [] }, '2026-02-02'), L.MAX_LEVEL);
    assert.deepEqual(next.tasks.map((t) => t.labels), [['done'], ['done']]);
  }
});
