// 手元で試すための API。データはメモリ上にだけ置かれ、止めると消える。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from './api.mjs';

export async function memoryQuery() {
  const db = new PGlite();
  await db.exec(await readFile(new URL('schema.sql', import.meta.url), 'utf8'));
  return async (sql, params) => (await db.query(sql, params)).rows;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const handler = createHandler({ query: await memoryQuery() });
  http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await handler(new Request(`http://127.0.0.1:8787${req.url}`, {
      method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(8787, '127.0.0.1', () => console.log('API: http://127.0.0.1:8787'));
}
