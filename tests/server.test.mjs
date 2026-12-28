import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createHandler, localTime, reminder } from '../server/api.mjs';
import { fakeGoogle, memoryQuery } from '../server/dev.mjs';
import { encrypt, vapidPublicKey } from '../server/webpush.mjs';

const google = fakeGoogle('client-1');
const SECRET = 's'.repeat(43);
const NONCE = crypto.createHash('sha256').update(SECRET).digest('base64url');

async function setup({ clientId = 'client-1' } = {}) {
  const query = await memoryQuery();
  const world = { now: new Date('2026-12-27T23:05:00Z'), pushed: [], status: 201 }; // 日本時間 12/28 8:05
  const handler = createHandler({
    query,
    clientId,
    now: () => world.now,
    fetcher: async (url, init) => {
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json(google.certs);
      world.pushed.push({ url, init }); return new Response(null, { status: world.status });
    },
  });
  const call = async (method, path, body, token, headers = {}) => {
    const res = await handler(new Request(`https://api.test${path}`, {
      method, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }));
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
  };
  // 通知の時刻を固定するテストに合わせ、ID トークンの時刻も world.now を基準にする
  const stamp = () => ({ iat: Math.floor(world.now / 1000), exp: Math.floor(world.now / 1000) + 3600 });
  const login = (claims = {}, secret = SECRET, header = {}) => call('POST', '/login',
    { token: google.issue({ ...stamp(), sub: '1', email: 'hachi@example.com', nonce: NONCE, ...claims }, header), secret });
  return { query, world, call, handler, login, stamp };
}
const doc = (tasks) => ({ tasks, labels: [], bee: {}, deleted: {} });
const task = (title, due, labels = []) => ({ id: title, title, due, labels });

test('Web Push の暗号化が RFC 8291 の例と一致する', () => {
  const out = encrypt('When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('Googleでログイン・ログアウト', async () => {
  const { call, query, login } = await setup();
  assert.equal((await call('GET', '/login')).data.clientId, 'client-1');
  const first = await login();
  assert.equal(first.status, 200);
  assert.equal(first.data.name, 'hachi@example.com');
  const second = await login({ email: 'renamed@example.com' }); // メールが変わっても同じ人
  assert.equal(second.status, 200);
  await login({ sub: '2' });
  assert.equal((await query('select id from users', [])).length, 2);
  const rows = JSON.stringify([await query('select * from users', []), await query('select * from sessions', [])]);
  assert.equal(rows.includes('example.com') || rows.includes(first.data.token), false);
  await call('POST', '/logout', {}, first.data.token);
  assert.equal((await call('GET', '/doc', null, first.data.token)).status, 401);
  assert.equal((await call('GET', '/doc', null, second.data.token)).status, 200);
  assert.equal((await call('GET', '/doc')).status, 401);
});

test('正しくない ID トークンではログインできない', async () => {
  const { call, login, query, stamp } = await setup();
  const { iat } = stamp();
  for (const claims of [{ aud: 'other-app' }, { iss: 'https://evil.example' }, { exp: iat - 1 }, { iat: iat - 700 },
    { iat: iat + 4000 }, { nonce: 'x' }, { nonce: undefined }, { sub: '' }, { sub: 5 }]) {
    assert.equal((await login(claims)).status, 401, JSON.stringify(claims));
  }
  assert.equal((await login({}, 't'.repeat(43))).status, 401); // 別のブラウザに渡った場合
  assert.equal((await login({}, SECRET, { alg: 'none' })).status, 401);
  assert.equal((await login({}, SECRET, { alg: 'HS256' })).status, 401);
  assert.equal((await login({}, SECRET, { kid: 'unknown' })).status, 401);
  const good = { ...stamp(), sub: '1', nonce: NONCE };
  const forged = fakeGoogle('client-1').issue(good); // 別の鍵で署名
  const [head, , signature] = google.issue(good).split('.');
  const altered = [head, Buffer.from(JSON.stringify({ ...good, sub: '9' })).toString('base64url'), signature].join('.');
  for (const token of [forged, altered, `${head}.x.y`, 'a.b.c', '', null, 1]) {
    assert.equal((await call('POST', '/login', { token, secret: SECRET })).status, 401);
  }
  assert.equal((await query('select id from users', [])).length, 0);
});

test('クライアントIDが未設定なら準備中と答える', async () => {
  const { call, login } = await setup({ clientId: '' });
  assert.equal((await call('GET', '/login')).status, 503);
  assert.equal((await login({ aud: '' })).status, 503);
});

test('古い版からの上書きを断り、他の人のデータは見えない', async () => {
  const { call, login } = await setup();
  const a = (await login()).data.token;
  const b = (await login({ sub: '2' })).data.token;
  assert.deepEqual((await call('GET', '/doc', null, a)).data, { doc: null, version: 0 });
  assert.equal((await call('PUT', '/doc', { doc: doc([task('秘密')]), version: 0 }, a)).data.version, 1);
  assert.equal((await call('PUT', '/doc', { doc: doc([]), version: 0 }, a)).status, 409);
  assert.equal((await call('GET', '/doc', null, a)).data.doc.tasks[0].title, '秘密');
  assert.equal((await call('GET', '/doc', null, b)).data.doc, null);
  assert.equal((await call('PUT', '/doc', { doc: { tasks: 1 }, version: 0 }, b)).status, 400);
  assert.equal((await call('PUT', '/doc', { doc: doc([task('x'.repeat(1000001))]), version: 0 }, b)).status, 413);
  await call('DELETE', '/account', {}, a);
  assert.equal((await call('GET', '/doc', null, a)).status, 401);
});

test('決めたサイトからの呼び出しだけをブラウザに許可する', async () => {
  const { handler } = await setup();
  const ask = (origin) => handler(new Request('https://api.test/doc', { method: 'OPTIONS', headers: { origin } }));
  assert.equal((await ask('https://shin31500929.github.io')).headers.get('access-control-allow-origin'), 'https://shin31500929.github.io');
  assert.equal((await ask('https://evil.example')).headers.get('access-control-allow-origin'), null);
});

test('通知の文面は期限の近い未完了だけを対象にする', () => {
  const tasks = [task('昨日', '2026-12-27'), task('今日', '2026-12-28'), task('明日', '2026-12-29'), task('2日後', '2026-12-30'),
    task('3日後', '2026-12-31'), task('昔', '2026-12-01'), task('済', '2026-12-28', ['done']), task('なし', '')];
  const r = reminder(JSON.stringify(doc(tasks)), '2026-12-28');
  assert.equal(r.title, '期限のお知らせ（4件）');
  assert.equal(r.body, '期限を過ぎています：昨日\n今日が期限：今日\n明日が期限：明日\n3日後が期限：3日後');
  assert.equal(reminder(null, '2026-12-28'), null);
  assert.deepEqual(localTime(new Date('2026-12-27T15:00:00Z'), 'Asia/Tokyo'), { day: '2026-12-28', hour: 0 });
});

test('指定した時刻に1日1回だけ通知し、無効になった登録は消す', async () => {
  const { call, world, query, login } = await setup();
  const token = (await login()).data.token;
  await call('PUT', '/doc', { doc: doc([task('レポート', '2026-12-28')]), version: 0 }, token);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x',
    keys: { p256dh: ecdh.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  const register = (over = {}) => call('POST', '/push', { subscription, tz: 'Asia/Tokyo', hour: 8, ...over }, token);
  assert.equal((await register({ subscription: { ...subscription, endpoint: 'https://169.254.169.254/x' } })).status, 400);
  assert.equal((await register({ tz: 'Nowhere/X' })).status, 400);
  assert.equal((await register()).status, 200);
  const cron = () => call('POST', '/cron', {}, null, { 'x-neon-trigger-invocation-id': '1' });

  assert.equal((await call('POST', '/cron', {})).status, 401);
  world.now = new Date('2026-12-27T22:05:00Z');
  assert.equal((await cron()).data.sent, 0); // 7時台
  world.now = new Date('2026-12-27T23:05:00Z');
  world.status = 500;
  assert.equal((await cron()).data.sent, 0); // 失敗したら次回にやり直す
  world.status = 201;
  assert.equal((await cron()).data.sent, 1);
  assert.equal((await cron()).data.sent, 0); // 同じ日には二度送らない
  const { data } = await call('GET', '/vapid');
  assert.match(world.pushed[0].init.headers.authorization, new RegExp(`k=${data.key}$`));
  assert.equal(vapidPublicKey((await query('select value from settings', []))[0].value), data.key);
  world.now = new Date('2026-12-28T23:05:00Z');
  world.status = 410;
  await cron();
  assert.equal((await query('select * from push_subscriptions', [])).length, 0);
});
