// オフラインでも開けるようにする保存と、期限の通知の表示。
const CACHE = 'workshift-1';
const FILES = ['./', 'css/style.css', 'js/config.js', 'js/logic.js', 'js/bee.js', 'js/sync.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('workshift-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 通信できるときは常に最新を使い、できないときだけ保存した分を使う
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true }))
    || (e.request.mode === 'navigate' && await caches.match('./')) || Response.error()));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { /* 空の通知でも下の文面を出す */ }
  e.waitUntil(self.registration.showNotification(data.title || 'WorkShift', {
    body: data.body || '期限が近いやることがあります。', icon: 'icons/icon-192.png', tag: 'workshift',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const page = list.find((c) => c.url.startsWith(self.registration.scope));
    return page ? page.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
