// ログインと端末間の同期。画面には触れず、状態の変化だけを知らせる。
(function () {
  'use strict';

  const L = globalThis.Logic;
  const AUTH = 'workshift.auth';
  const PENDING = 'workshift.login';

  globalThis.createSync = function createSync({ api, getState, applyState, onChange }) {
    let status = 'idle'; // idle | syncing | ok | offline | error
    let message = '';
    let running = false;
    let again = false;
    let timer;

    const auth = () => {
      try { return JSON.parse(localStorage.getItem(AUTH)); } catch { return null; }
    };
    const setAuth = (value) => {
      if (value) localStorage.setItem(AUTH, JSON.stringify(value));
      else localStorage.removeItem(AUTH);
    };
    const report = (next, text = '') => {
      if (next === status && text === message) return;
      status = next;
      message = text;
      onChange();
    };

    async function call(method, path, body, token = (auth() || {}).token) {
      let response;
      try {
        response = await fetch(api + path, {
          method,
          headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        throw Object.assign(new Error('通信できませんでした。接続を確認してください。'), { offline: true });
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.error || '通信に失敗しました。'), { status: response.status });
      return data;
    }

    async function exchange(token) {
      for (let tries = 0; tries < 5; tries += 1) {
        const { doc, version } = await call('GET', '/doc', null, token);
        if ((auth() || {}).token !== token) return; // 待つ間にログアウトした
        const remote = L.normalize(doc);
        const local = getState();
        const merged = remote ? L.merge(local, remote) : local;
        if (JSON.stringify(merged) !== JSON.stringify(local)) applyState(merged);
        if (remote && JSON.stringify(merged) === JSON.stringify(remote)) return;
        try {
          await call('PUT', '/doc', { doc: merged, version }, token);
          return;
        } catch (e) {
          if (e.status !== 409) throw e; // 409 は他の端末が先に保存した合図なので、取り直す
        }
      }
      throw new Error('ほかの端末の保存と重なりました。もう一度お試しください。');
    }

    async function sync() {
      clearTimeout(timer);
      const current = auth();
      if (!current) return;
      if (running) { again = true; return; }
      running = true;
      if (status === 'idle') report('syncing'); // 2回目からは表示を変えずに裏で同期する
      try {
        await exchange(current.token);
        report('ok');
      } catch (e) {
        if (e.status === 401) {
          if ((auth() || {}).token === current.token) setAuth(null);
          report('error', 'ログインの期限が切れました。ログインし直してください。');
        } else report(e.offline ? 'offline' : 'error', e.message);
      } finally {
        running = false;
        if (again) { again = false; schedule(); }
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (auth()) timer = setTimeout(sync, 1500);
    }

    // ---- Google ログイン ----

    const random = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, '');
    const here = () => location.origin + location.pathname.replace(/index\.html$/, '');

    /** Google のログイン画面へ移動する。終わるとこのページに戻ってくる */
    async function login() {
      const { url, clientId } = await call('GET', '/login', null, null);
      const pending = { state: random(), secret: random() };
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.secret));
      const nonce = btoa(String.fromCharCode(...new Uint8Array(hash)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      localStorage.setItem(PENDING, JSON.stringify(pending));
      location.assign(`${url}?${new URLSearchParams({
        client_id: clientId, redirect_uri: here(), response_type: 'id_token', scope: 'openid email',
        state: pending.state, nonce, prompt: 'select_account',
      })}`);
    }

    /** Google から戻ってきた直後なら、ログインを終わらせて true を返す */
    async function finishLogin() {
      const result = new URLSearchParams(location.hash.slice(1));
      if (!result.has('state') || !(result.has('id_token') || result.has('error'))) return false;
      history.replaceState(null, '', location.pathname + location.search); // 履歴にトークンを残さない
      let pending = null;
      try { pending = JSON.parse(localStorage.getItem(PENDING)); } catch { /* 下で断る */ }
      localStorage.removeItem(PENDING);
      if (result.get('error') === 'access_denied') report('error', 'ログインをキャンセルしました。');
      else if (!pending || pending.state !== result.get('state') || result.has('error')) {
        report('error', 'ログインできませんでした。もう一度お試しください。');
      } else {
        report('syncing');
        try {
          setAuth(await call('POST', '/login', { token: result.get('id_token'), secret: pending.secret }, null));
          await sync();
        } catch (e) {
          report('error', e.message);
        }
      }
      return true;
    }

    async function leave(method, path) {
      await call(method, path, {});
      clearTimeout(timer);
      setAuth(null);
      report('idle');
    }

    return {
      sync, schedule,
      user: auth,
      state: () => ({ status, message }),
      login, finishLogin,
      logout: () => leave('POST', '/logout'),
      removeAccount: () => leave('DELETE', '/account'),
    };
  };
})();
