// 手元で試すための API。データはメモリ上にだけ置かれ、止めると消える。
import crypto from 'node:crypto';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from './api.mjs';

export async function memoryQuery() {
  const db = new PGlite();
  await db.exec(await readFile(new URL('schema.sql', import.meta.url), 'utf8'));
  return async (sql, params) => (await db.query(sql, params)).rows;
}

/** 本物の代わりに ID トークンを発行する、手元専用の Google */
export function fakeGoogle(clientId = 'local-client') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return {
    certs: { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'local', alg: 'RS256' }] },
    issue(claims, header = {}) {
      const time = Math.floor(Date.now() / 1000);
      const data = `${encode({ alg: 'RS256', kid: 'local', ...header })}.${encode({
        iss: 'https://accounts.google.com', aud: clientId, iat: time, exp: time + 3600, ...claims })}`;
      return `${data}.${crypto.sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')}`;
    },
  };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const google = fakeGoogle();
  const handler = createHandler({
    query: await memoryQuery(),
    google: { clientId: 'local-client', authorizeUrl: 'http://127.0.0.1:8787/fake-google' },
    fetcher: async (url, init) => (url.endsWith('/certs') ? Response.json(google.certs) : fetch(url, init)),
  });
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1:8787');
    if (url.pathname === '/fake-google') {
      const ask = url.searchParams;
      const back = new URL(ask.get('redirect_uri'));
      if (back.origin !== 'http://127.0.0.1:4173') { res.writeHead(400).end(); return; }
      const link = (name) => {
        const token = google.issue({ sub: name, email: `${name}@example.com`, nonce: ask.get('nonce') });
        return `<p><a href="${back.href}#${new URLSearchParams({ state: ask.get('state'), id_token: token }).toString().replace(/&/g, '&amp;')}">${name}@example.com</a>`;
      };
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>開発用</title><h1>開発用の偽Googleログイン</h1>${link('hachi')}${link('mitsu')}`);
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await handler(new Request(`http://127.0.0.1:8787${req.url}`, {
      method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(8787, '127.0.0.1', () => console.log('API: http://127.0.0.1:8787'));
}
