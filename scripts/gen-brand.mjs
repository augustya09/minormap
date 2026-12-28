// Draws the share picture (og.png) and the app icons into public/, from the site's own mark and its own shelf, so they
// never drift from the site. Needs Playwright with Chromium, and a running copy of the site:
//   npm run dev
//   node scripts/gen-brand.mjs http://localhost:4321
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { NAME } from '../src/lib/address.mjs';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const out = path.resolve('public');
const NIGHT = '#121517'; // --ground in the dark
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();

// The mark is four books, 27 units across and 24 high.
const books = (await fs.readFile('src/components/ui/Mark.astro', 'utf8')).match(/<path.*\/>/)[0].replaceAll(' />', '/>');
/** The mark, `wide` units across, in the middle of a 40 by 40 square. */
const mark = (wide) => { const k = wide / 27; return `<g transform="translate(${(20 - 13.5 * k).toFixed(2)} ${(20 - 12 * k).toFixed(2)}) scale(${k.toFixed(3)})">${books}</g>`; };
const svg = (inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${inside}</svg>`;
const plate = (wide, r = 0) => svg(`<rect width="40" height="40" rx="${r}" fill="${NIGHT}"/>${mark(wide)}`);

// In a browser's tab the books stand on their own: their colours hold on light and on dark.
await fs.writeFile(path.join(out, 'favicon.svg'), svg(mark(38)) + '\n');
// Phones cut icons into circles and squircles, so the last two fill the whole square and keep the books well inside it.
for (const [file, size, drawing] of [['icon-192.png', 192, plate(27, 8)], ['icon-512.png', 512, plate(27, 8)], ['icon-maskable.png', 512, plate(20)], ['apple-touch-icon.png', 180, plate(25)]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${drawing}`);
  await p.screenshot({ path: path.join(out, file), omitBackground: true });
  await p.close();
}

// The share picture is seen as a small card in a chat, so: what this is, very big, over the shelf itself.
// Nothing in it changes from one semester to the next, so the amber slips stay out of it.
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'dark', reducedMotion: 'reduce' });
await p.goto(`${base}/`, { waitUntil: 'networkidle' });
await p.evaluate(({ name, out }) => {
  const shelf = document.getElementById('shelf'), el = document.createElement('div');
  shelf.classList.remove('first');
  shelf.querySelector('.out').classList.remove('out');
  document.getElementById(out).classList.add('out');
  el.id = 'share';
  el.innerHTML = `<p class="sh-l">${document.querySelector('.logo svg').outerHTML}${name}</p><h1>${document.querySelector('h1').innerHTML}</h1><p class="sh-k">An unofficial student guide</p>`;
  el.append(shelf);
  document.body.replaceChildren(el);
}, { name: NAME, out: 'b-physics' });
await p.addStyleTag({ content: `
  body { display: block !important; min-height: 0 !important; overflow: hidden; }
  #share { position: fixed; inset: 0; background: var(--ground); color: var(--ink); }
  #share > * { position: absolute; margin: 0; }
  .sh-l { left: 56px; top: 40px; display: flex; align-items: center; gap: 16px; font: 600 38px/1 var(--f-title); letter-spacing: -.015em; }
  .sh-l svg { width: 45px; height: 40px; }
  #share h1 { left: 54px; top: 102px; font-size: 86px; line-height: 1; letter-spacing: -.022em; }
  .sh-k { right: 56px; top: 46px; font-size: 27px; line-height: 1; color: var(--ink-2); }
  #share .shelf { --k: 1.3px; --h: 346px; --d: 238px; left: 0; right: 0; top: 296px; }
  #share .bays { padding-inline: 56px; }
  #share :is(.slip, .key, .now, .bay h2) { display: none; }
  #share .bays { gap: 28px; }
  #share .bay ul { height: 376px; margin-bottom: 56px; }` });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(400);
await p.screenshot({ path: path.join(out, 'og.png') });
await b.close();
console.log('Wrote og.png, favicon.svg, icon-192.png, icon-512.png, icon-maskable.png and apple-touch-icon.png to public/');
