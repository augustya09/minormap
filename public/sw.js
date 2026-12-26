// Offline support: pages you've visited, and the site's own files, stay available without a connection.
const CACHE = 'minormap-v3';
const MAX = 300;
const OFFLINE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="theme-color" content="#16140f"><title>Offline · MinorMap</title><body style="font:700 20px/1.45 system-ui;margin:0;min-height:100vh;background:#ffd21f;color:#16140f"><div style="max-width:30em;margin:0 auto;padding:15vh 24px"><h1 style="font-size:clamp(48px,12vw,96px);line-height:.95;letter-spacing:-.03em;margin:0 0 24px">You\'re offline</h1><p>You haven\'t opened this page before, so there\'s no saved copy. Pages you\'ve visited still work.</p><p><a href="/" style="display:inline-block;background:#16140f;color:#fffdf4;padding:14px 20px;border-radius:4px;text-decoration:none">Go to the home page</a></p></div>';

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './search.json', './favicon.svg'])).catch(() => {}));
});
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Saves a good answer under `key`, and drops the oldest once there are too many (old versions of files pile up).
const save = (key, res) => caches.open(CACHE).then(async (c) => {
  await c.put(key, res);
  const ks = await c.keys();
  if (ks.length > MAX) await Promise.all(ks.slice(0, ks.length - MAX).map((k) => c.delete(k)));
}).catch(() => {});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  const u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  // Live data, sign-in and visitor counts always go to the network. The text-recognition files are big, so the browser's own cache keeps those.
  if (/^\/(api|_vercel|ocr)\//.test(u.pathname)) return;

  // Files with a hash in their name never change, so a saved copy is always right.
  if (u.pathname.startsWith('/_astro/')) {
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { if (res.ok) e.waitUntil(save(r, res.clone())); return res; })));
    return;
  }

  // Everything else can change (pages, the search list, icons): ask the network, and use the saved copy when offline.
  const page = r.mode === 'navigate';
  const key = u.origin + u.pathname;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && !res.redirected && !u.pathname.startsWith('/community/thread')) e.waitUntil(save(key, res.clone()));
    return res;
  }).catch(async () => (await caches.match(key)) || (page ? new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } }) : Response.error())));
});
