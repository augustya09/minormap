// Draws the share picture (og.png) and the app icons into public/, using the site's own lettering, colours and map,
// so they never drift from the site. Needs Playwright with Chromium, and a running copy of the site:
//   npm run dev
//   node scripts/gen-brand.mjs http://localhost:4321
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const out = path.resolve('public');
const YELLOW = '#ffd21f', INK = '#16140f';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();

// The mark: an M ridden like a line, with one ring where it turns. The same drawing as the logo in Base.astro.
const mark = `<path d="M8 29V13L20 24 32 13V29" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="24" r="4.6" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
const plate = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="5" fill="${YELLOW}"/>${mark}</svg>`;
// Phones cut icons into circles and squircles, so these two fill the whole square and keep the mark well inside it.
const full = (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${YELLOW}"/><g transform="translate(20 20) scale(${k}) translate(-20 -21)">${mark}</g></svg>`;

await fs.writeFile(path.join(out, 'favicon.svg'), plate);
for (const [file, size, svg] of [['icon-192.png', 192, plate], ['icon-512.png', 512, plate], ['icon-maskable.png', 512, full(0.72)], ['apple-touch-icon.png', 180, full(0.86)]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await p.screenshot({ path: path.join(out, file), omitBackground: true });
  await p.close();
}

// The share picture is seen as a small card in a chat, so: few words, very big, beside a close-up of the real map.
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
await p.goto(`${base}/`, { waitUntil: 'networkidle' });
await p.evaluate(({ mark }) => {
  const map = document.querySelector('.metro-scroll').cloneNode(true);
  map.querySelectorAll('.train, title').forEach((e) => e.remove());
  const kicker = document.querySelector('.hero .kicker, .kicker')?.textContent.trim() ?? '';
  const el = document.createElement('div');
  el.id = 'share';
  el.innerHTML = `<div class="sh-board"><p class="sh-logo"><svg viewBox="2 7 36 28" width="62" height="48">${mark}</svg>MinorMap</p><p class="sh-h">Every BITS<br>minor, on<br>one map.</p><p class="sh-k">${kicker}</p></div><div class="sh-map"></div>`;
  el.querySelector('.sh-map').append(map);
  document.body.replaceChildren(el);
  // A close-up of the busiest corner: five lines and four shared courses.
  map.querySelector('.metro-svg').setAttribute('viewBox', '745 63 356 441');
}, { mark });
await p.addStyleTag({ content: `
  body { display: block !important; min-height: 0 !important; overflow: hidden; }
  #share { position: fixed; inset: 0; display: grid; grid-template-columns: 692px 508px; background: ${YELLOW}; color: ${INK}; }
  .sh-board { display: flex; flex-direction: column; justify-content: space-between; padding: 36px 0 32px 52px; }
  .sh-board p { margin: 0; }
  .sh-logo { display: flex; align-items: center; gap: 16px; font: 800 46px/1 var(--f-board); font-stretch: 84%; }
  .sh-logo svg { margin-top: -8px; }
  .sh-h { font: 800 176px/0.87 var(--f-board); font-stretch: 75%; letter-spacing: -0.01em; }
  .sh-k { font: 700 23px/1.2 var(--f-sans); }
  .sh-map { background: #fff; border-left: 8px solid ${INK}; overflow: hidden; }
  .sh-map .metro-scroll { overflow: visible; padding: 0; margin: 0; height: 100%; }
  .sh-map .metro-svg { width: 500px !important; height: 630px !important; max-width: none; min-width: 0; display: block; }` });
await p.evaluate(() => document.fonts.ready);
await p.evaluate(() => {
  // Lines may run off the edge; words and plates are either whole or not there.
  const edge = document.querySelector('.sh-map').getBoundingClientRect();
  document.querySelectorAll('.sh-map text, .sh-map .tm').forEach((e) => {
    const r = e.getBoundingClientRect();
    if (r.left < edge.left + 14 || r.right > edge.right - 8 || r.top < 8 || r.bottom > 622) e.remove();
  });
});
await p.screenshot({ path: path.join(out, 'og.png') });
await b.close();
console.log('Wrote og.png, favicon.svg, icon-192.png, icon-512.png, icon-maskable.png and apple-touch-icon.png to public/');
