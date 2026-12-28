// Web Push の暗号化（RFC 8291）と送信元の署名（VAPID, RFC 8292）。
import crypto from 'node:crypto';

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const raw = (text) => Buffer.from(text, 'base64url');

export function encrypt(message, p256dh, auth, test = {}) {
  const ecdh = crypto.createECDH('prime256v1');
  if (test.privateKey) ecdh.setPrivateKey(raw(test.privateKey));
  else ecdh.generateKeys();
  const salt = test.salt ? raw(test.salt) : crypto.randomBytes(16);
  const receiver = raw(p256dh);
  const sender = ecdh.getPublicKey();
  const hkdf = (key, saltBytes, info, size) => Buffer.from(crypto.hkdfSync('sha256', key, saltBytes, info, size));

  const secret = hkdf(ecdh.computeSecret(receiver), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]), 32);
  const key = hkdf(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096);
  head[4] = sender.length;
  return Buffer.concat([salt, head, sender,
    cipher.update(Buffer.concat([Buffer.from(message), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
}

export function createVapidKey() {
  return JSON.stringify(crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }));
}

export function vapidPublicKey(jwkText) {
  const { x, y } = JSON.parse(jwkText);
  return b64(Buffer.concat([Buffer.from([4]), raw(x), raw(y)]));
}

function authorization(endpoint, jwkText, subject) {
  const part = (value) => b64(JSON.stringify(value));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject,
  })}`;
  const key = crypto.createPrivateKey({ key: JSON.parse(jwkText), format: 'jwk' });
  return `vapid t=${body}.${b64(crypto.sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${vapidPublicKey(jwkText)}`;
}

/** 送信先のサーバーが返した HTTP ステータスを返す */
export async function send(subscription, payload, jwkText, subject, fetcher = fetch) {
  const response = await fetcher(subscription.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: authorization(subscription.endpoint, jwkText, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '43200',
      urgency: 'normal',
    },
    body: encrypt(JSON.stringify(payload), subscription.p256dh, subscription.auth),
  });
  return response.status;
}
