// 兄弟局 · Service Worker —— 让“添加到主屏幕”后可秒开、断网也能打开页面外壳
// 策略：只在页面正常加载资源时顺手缓存（缓存优先 + 后台更新），不在安装时批量预抓取，
//       避免首次打开/对局中占用隧道连接；/api/*、/ws、/healthz 永远直连网络，不经过缓存。
const VERSION = 'xjd-shell-v2';
const CORE = ['/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function putInCache(req, res) {
  if (res && res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 实时接口一律直连
  if (url.pathname === '/api/poll' || url.pathname === '/api/send' || url.pathname === '/ws' || url.pathname === '/healthz') return;

  // 页面导航：网络优先（保证拿到最新版），断网/超时则退回缓存里的首页
  if (req.mode === 'navigate') {
    const net = fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put('/', copy)).catch(() => {});
      }
      return res;
    });
    event.waitUntil(net.catch(() => {}));
    event.respondWith(
      Promise.race([
        net,
        new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 6000))
      ]).catch(() => caches.match('/').then((hit) => hit || net))
    );
    return;
  }

  // 静态资源：有缓存先用缓存秒开，同时后台向服务器拿最新版（下次打开生效）；没缓存则走网络并顺手缓存
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => putInCache(req, res));
      if (hit) {
        event.waitUntil(net.catch(() => {}));
        return hit;
      }
      return net;
    })
  );
});
