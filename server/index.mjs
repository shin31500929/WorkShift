// Neon Functions の入口。データベースには Neon の HTTP 接続で問い合わせる。
import { createHandler } from './api.mjs';

async function query(sql, params) {
  const url = process.env.DATABASE_URL;
  const host = new URL(url).hostname.replace(/^[^.]+\./, 'api.');
  const response = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': url, 'Neon-Raw-Text-Output': 'true' },
    body: JSON.stringify({ query: sql, params: params.map((p) => (p === null ? null : String(p))) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`database: ${result.message}`);
  return result.rows;
}

export default { fetch: createHandler({ query, clientId: process.env.GOOGLE_CLIENT_ID }) };
