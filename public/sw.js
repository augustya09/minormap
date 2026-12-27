// Offline support: pages you've visited, and the site's own files, stay available without a connection.
const CACHE = 'minormap-v5';
const MAX = 300;
const OFFLINE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Offline · MinorMap</title><style>body{margin:0;font:17.5px/1.5 system-ui,sans-serif;background:light-dark(#fdfdfc,#14171b);color:light-dark(#191a1c,#ebebe8)}main{max-width:34em;margin:0 auto;padding:15vh 24px}h1{margin:0 0 12px;font:600 36px/1.15 Georgia,serif}a{color:light-dark(#1f3f8f,#b3c6f2)}</style><main><h1>You\'re offline</h1><p>There\'s no saved copy of this page, because you haven\'t opened it on this device before. Pages you have opened still work.</p><p><a href="/">All minors</a></p></main>';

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
  // Problem reports and visitor counts always go to the network. The text-recognition files are big, so the browser's own cache keeps those.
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
    if (res.ok && !res.redirected) e.waitUntil(save(key, res.clone()));
    return res;
  }).catch(async () => (await caches.match(key)) || (page ? new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } }) : Response.error())));
});
