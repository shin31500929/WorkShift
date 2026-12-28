// ログイン・同期・通知の API。query(sql, params) と fetcher を外から渡す。
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { createVapidKey, send, vapidPublicKey } from './webpush.mjs';

const scrypt = promisify(crypto.scrypt);
const APP_URL = 'https://shin31500929.github.io/WorkShift/';
const ORIGINS = ['https://shin31500929.github.io', 'http://localhost:4173', 'http://127.0.0.1:4173'];
const MAX_USERS = 50;
const MAX_DOC = 1000000;
const PUSH_HOSTS = /^(fcm\.googleapis\.com|.+\.push\.services\.mozilla\.com|.+\.push\.apple\.com|.+\.notify\.windows\.com)$/;

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const hashPassword = async (password, salt) =>
  (await scrypt(password.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 })).toString('hex');

/** その地域の今の日付(YYYY-MM-DD)と時 */
export function localTime(date, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** 3日前・前日・当日と、期限切れ3日目までのタスクを知らせる。なければ null */
export function reminder(docText, today) {
  const doc = JSON.parse(docText || '{"tasks":[]}');
  const groups = { over: [], today: [], tomorrow: [], soon: [] };
  for (const t of doc.tasks) {
    if (!t.due || t.labels.includes('done')) continue;
    const left = Math.round((Date.parse(t.due) - Date.parse(today)) / 86400000);
    if (left < 0 && left >= -3) groups.over.push(t.title);
    else if (left === 0) groups.today.push(t.title);
    else if (left === 1) groups.tomorrow.push(t.title);
    else if (left === 3) groups.soon.push(t.title);
  }
  const line = (label, titles) => {
    if (!titles.length) return null;
    const names = titles.slice(0, 3).map((t) => (t.length > 30 ? `${t.slice(0, 29)}…` : t)).join('、');
    return `${label}：${names}${titles.length > 3 ? ` ほか${titles.length - 3}件` : ''}`;
  };
  const lines = [line('期限切れ', groups.over), line('今日まで', groups.today),
    line('明日まで', groups.tomorrow), line('あと3日', groups.soon)].filter(Boolean);
  if (!lines.length) return null;
  const count = Object.values(groups).reduce((n, g) => n + g.length, 0);
  return { title: `期限が近いやることが${count}件あります`, body: lines.join('\n') };
}

export function createHandler({ query, fetcher = fetch, now = () => new Date() }) {
  const one = async (sql, params) => (await query(sql, params))[0];

  async function vapid() {
    const find = () => one("select value from settings where key = 'vapid'", []);
    let row = await find();
    if (!row) {
      await query("insert into settings(key, value) values ('vapid', $1) on conflict do nothing", [createVapidKey()]);
      row = await find();
    }
    return row.value;
  }

  async function limit(key, max, minutes) {
    const row = await one(
      "select count(*)::int as n from attempts where key = $1 and at > now() - $2::int * interval '1 minute'", [key, minutes]);
    if (Number(row.n) >= max) throw new Fail(429, '試行回数が多すぎます。しばらく待ってからもう一度お試しください。');
    await query('insert into attempts(key) values ($1)', [key]);
  }

  async function startSession(user) {
    const token = crypto.randomBytes(32).toString('base64url');
    await query("insert into sessions(token_hash, user_id, expires_at) values ($1, $2, now() + interval '365 days')", [sha(token), user.id]);
    return { token, name: user.name };
  }

  function credentials(body) {
    const name = typeof body.name === 'string' ? body.name.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!/^[a-z0-9_-]{3,30}$/.test(name)) throw new Fail(400, 'ログインIDは半角の英数字と _ - で3〜30文字にしてください。');
    if (password.length < 10 || password.length > 200) throw new Fail(400, 'パスワードは10文字以上にしてください。');
    return { name, password };
  }

  const sendTo = async (sub, message) => send(sub, { ...message, url: APP_URL }, await vapid(), APP_URL, fetcher);
  const forget = (endpoint) => query('delete from push_subscriptions where endpoint = $1', [endpoint]);

  const open = {
    'GET /health': async () => {
      await one('select count(*)::int as n from settings', []);
      return { ok: true };
    },
    'GET /vapid': async () => ({ key: vapidPublicKey(await vapid()) }),
    'POST /signup': async (body) => {
      const { name, password } = credentials(body);
      await limit('signup', 20, 60);
      const salt = crypto.randomBytes(16).toString('hex');
      const user = await one(
        `insert into users(name, salt, hash) select $1, $2, $3 where (select count(*) from users) < ${MAX_USERS}
         on conflict (name) do nothing returning id, name`, [name, salt, await hashPassword(password, salt)]);
      if (user) return startSession(user);
      if (await one('select 1 as x from users where name = $1', [name])) throw new Fail(409, 'このログインIDはすでに使われています。');
      throw new Fail(403, '登録できる人数の上限に達しています。');
    },
    'POST /login': async (body) => {
      const { name, password } = credentials(body);
      await limit(`login:${name}`, 10, 15);
      const user = await one('select id, name, salt, hash from users where name = $1', [name]);
      const hash = await hashPassword(password, user ? user.salt : 'unknown');
      if (!user || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.hash))) {
        throw new Fail(401, 'ログインIDかパスワードが違います。');
      }
      await query('delete from attempts where key = $1', [`login:${name}`]);
      return startSession(user);
    },
    // Neon の定期実行だけがこのヘッダーを付けられる（外部から付けたものは Neon が取り除く）
    'POST /cron': async (body, request) => {
      if (!request.headers.get('x-neon-trigger-invocation-id')) throw new Fail(401, 'unauthorized');
      const rows = await query(
        'select p.endpoint, p.p256dh, p.auth, p.tz, p.hour, p.last_sent, u.doc from push_subscriptions p join users u on u.id = p.user_id', []);
      let sent = 0;
      for (const row of rows) {
        const { day, hour } = localTime(now(), row.tz);
        const late = hour - Number(row.hour);
        if (late < 0 || late > 2 || row.last_sent === day) continue;
        const message = reminder(row.doc, day);
        if (!message) continue;
        // 先に送信済みにして、同時に実行されても二重に送らない
        const claimed = await one(
          'update push_subscriptions set last_sent = $1 where endpoint = $2 and last_sent is distinct from $1 returning endpoint',
          [day, row.endpoint]);
        if (!claimed) continue;
        const status = await sendTo(row, message).catch(() => 0);
        if (status === 404 || status === 410) await forget(row.endpoint);
        else if (status >= 200 && status < 300) sent += 1;
        else {
          console.error(`push failed: ${status}`);
          await query('update push_subscriptions set last_sent = $1 where endpoint = $2', [row.last_sent, row.endpoint]);
        }
      }
      await query("delete from sessions where expires_at < now()", []);
      await query("delete from attempts where at < now() - interval '1 day'", []);
      console.log(`cron: ${rows.length} subscriptions, ${sent} sent`);
      return { sent };
    },
  };

  const member = {
    'POST /logout': async (user) => {
      await query('delete from sessions where token_hash = $1', [user.token_hash]);
      return {};
    },
    'GET /doc': async (user) => {
      const row = await one('select doc, version from users where id = $1', [user.id]);
      return { doc: row.doc ? JSON.parse(row.doc) : null, version: Number(row.version) };
    },
    'PUT /doc': async (user, body) => {
      const { doc, version } = body;
      if (!doc || !Array.isArray(doc.tasks) || !Array.isArray(doc.labels) || !Number.isInteger(version)
        || !doc.tasks.every((t) => t && typeof t.title === 'string' && Array.isArray(t.labels))) throw new Fail(400, 'データの形式が正しくありません。');
      const row = await one('update users set doc = $1, version = version + 1 where id = $2 and version = $3 returning version',
        [JSON.stringify(doc), user.id, version]);
      if (!row) throw new Fail(409, 'conflict');
      return { version: Number(row.version) };
    },
    'DELETE /account': async (user) => {
      await query('delete from users where id = $1', [user.id]);
      return {};
    },
    'POST /push': async (user, body) => {
      const { subscription, tz, hour } = body;
      let host = '';
      try {
        const url = new URL(subscription.endpoint);
        localTime(now(), tz); // 知らない地域名ならここで例外になる
        if (url.protocol === 'https:' && !url.port) host = url.hostname;
      } catch { /* 下でまとめて断る */ }
      const keys = (subscription && subscription.keys) || {};
      const size = (v) => (typeof v === 'string' ? Buffer.from(v, 'base64url').length : 0);
      if (!PUSH_HOSTS.test(host) || subscription.endpoint.length > 1000 || size(keys.p256dh) !== 65 || size(keys.auth) !== 16
        || !Number.isInteger(hour) || hour < 0 || hour > 23) throw new Fail(400, 'このブラウザの通知には対応していません。');
      await query(
        `insert into push_subscriptions(endpoint, user_id, p256dh, auth, tz, hour) values ($1, $2, $3, $4, $5, $6)
         on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
         tz = excluded.tz, hour = excluded.hour`, [subscription.endpoint, user.id, keys.p256dh, keys.auth, tz, hour]);
      return {};
    },
    'DELETE /push': async (user, body) => {
      await query('delete from push_subscriptions where endpoint = $1 and user_id = $2', [String(body.endpoint), user.id]);
      return {};
    },
    'POST /push/test': async (user, body) => {
      await limit(`test:${user.id}`, 10, 60);
      const sub = await one('select endpoint, p256dh, auth from push_subscriptions where endpoint = $1 and user_id = $2',
        [String(body.endpoint), user.id]);
      if (!sub) throw new Fail(404, '通知の登録が見つかりません。通知をオンにし直してください。');
      const status = await sendTo(sub, { title: 'WorkShift', body: '通知はこのように届きます。' }).catch(() => 0);
      if (status < 200 || status >= 300) throw new Fail(502, `通知を送れませんでした（${status}）。`);
      return {};
    },
  };

  async function route(request) {
    const key = `${request.method} ${new URL(request.url).pathname}`;
    if (!open[key] && !member[key]) throw new Fail(404, 'not found');
    let body = {};
    if (request.method !== 'GET') {
      const text = await request.text();
      if (text.length > MAX_DOC) throw new Fail(413, 'データが大きすぎます。');
      try {
        body = JSON.parse(text || '{}') || {};
      } catch {
        throw new Fail(400, 'invalid json');
      }
    }
    if (open[key]) return open[key](body, request);
    const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
    const user = token && await one(
      `select u.id, u.name, s.token_hash from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`, [sha(token)]);
    if (!user) throw new Fail(401, 'ログインし直してください。');
    return member[key](user, body);
  }

  return async function handler(request) {
    const origin = request.headers.get('origin');
    const headers = { 'cache-control': 'no-store', vary: 'origin' };
    if (ORIGINS.includes(origin)) {
      headers['access-control-allow-origin'] = origin;
      headers['access-control-allow-headers'] = 'authorization, content-type';
      headers['access-control-allow-methods'] = 'GET, POST, PUT, DELETE';
      headers['access-control-max-age'] = '86400';
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      return Response.json(await route(request), { headers });
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      return Response.json({ error: e instanceof Fail ? e.message : 'サーバーでエラーが起きました。' }, { status: e.status || 500, headers });
    }
  };
}
