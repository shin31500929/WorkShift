// Google ログインの確認。Google が発行した ID トークンの署名と中身を調べる。
import crypto from 'node:crypto';

export const GOOGLE = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  certsUrl: 'https://www.googleapis.com/oauth2/v3/certs',
};
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const MAX_AGE = 600; // ログインに使えるのは発行から10分以内

export function createVerifier({ clientId, certsUrl, fetcher, now }) {
  let keys = [];
  let loadedAt = 0;

  async function findKey(kid) {
    const age = now() - loadedAt;
    let key = keys.find((k) => k.kid === kid);
    // 鍵は入れ替わるので、1時間ごとと、知らない鍵のとき(1分に1回まで)に取り直す
    if (age > 3600000 || (!key && age > 60000)) {
      const response = await fetcher(certsUrl);
      if (!response.ok) throw new Error(`google certs: ${response.status}`);
      ({ keys } = await response.json());
      loadedAt = Number(now());
      key = keys.find((k) => k.kid === kid);
    }
    return key;
  }

  /** 正しければ { sub, email }、そうでなければ null。secret はログインを始めたブラウザだけが持つ値 */
  return async function verify(token, secret) {
    if (typeof token !== 'string' || token.length > 5000 || typeof secret !== 'string' || secret.length < 32) return null;
    const [head, payload, signature, extra] = token.split('.');
    if (!signature || extra !== undefined) return null;
    let header;
    let claims;
    try {
      header = JSON.parse(Buffer.from(head, 'base64url'));
      claims = JSON.parse(Buffer.from(payload, 'base64url'));
    } catch {
      return null;
    }
    if (!header || header.alg !== 'RS256' || !claims) return null;
    const key = await findKey(header.kid);
    if (!key || !crypto.verify('RSA-SHA256', Buffer.from(`${head}.${payload}`),
      crypto.createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))) return null;
    const time = now() / 1000;
    const nonce = crypto.createHash('sha256').update(secret).digest('base64url');
    if (!ISSUERS.includes(claims.iss) || claims.aud !== clientId || claims.nonce !== nonce
      || !(claims.exp > time) || !(claims.iat > time - MAX_AGE) || !(claims.iat < time + 300)
      || typeof claims.sub !== 'string' || !claims.sub) return null;
    return { sub: claims.sub, email: typeof claims.email === 'string' ? claims.email : '' };
  };
}
