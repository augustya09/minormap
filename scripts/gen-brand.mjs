// Draws the share picture (og.png) and the app icons into public/, using the site's own lettering, colours and list of
// minors, so they never drift from the site. Needs Playwright with Chromium, and a running copy of the site:
//   npm run dev
//   node scripts/gen-brand.mjs http://localhost:4321
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const out = path.resolve('public');
const INK = '#191a1c', PAPER = '#fdfdfc', NIGHT = '#14171b', CHALK = '#ebebe8'; // --ink and --ground, light and dark
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();

// The mark is the M of the headings' own typeface, as an outline, because an icon can't load a font.
const M = 'M31 0V36L131 49H153L246 36V0ZM40 628V664H161V614H151ZM118 0V658H160L165 347V0ZM371 0 140 614H129V664H243L446 121H420L426 138L617 664H658V620H649L639 595L424 0ZM549 0V36L662 50H702L826 36V0ZM622 0Q624 47 624 98Q625 150 626 203Q626 256 626 305L627 664H747Q745 618 744 566Q743 514 743 460Q743 407 743 355V311Q743 260 743 206Q743 151 744 99Q745 47 747 0ZM674 614V664H825V628L702 614Z';
/** The M, `wide` units across, in the middle of a 40 by 40 square. */
const mark = (wide) => { const k = wide / 795; return `<path class="m" transform="translate(${(20 - 428.5 * k).toFixed(2)} ${(20 + 332 * k).toFixed(2)}) scale(${k.toFixed(4)} ${(-k).toFixed(4)})" fill="${PAPER}" d="${M}"/>`; };
const svg = (inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${inside}</svg>`;
const plate = `<rect class="p" width="40" height="40" rx="5" fill="${INK}"/>${mark(29)}`;
// Phones cut icons into circles and squircles, so these two fill the whole square and keep the M well inside it.
const full = (wide) => svg(`<rect width="40" height="40" fill="${INK}"/>${mark(wide)}`);

// A browser's tabs can be dark, and there the plate turns light.
await fs.writeFile(path.join(out, 'favicon.svg'), svg(`<style>@media (prefers-color-scheme:dark){.p{fill:${CHALK}}.m{fill:${NIGHT}}}</style>${plate}`));
for (const [file, size, drawing] of [['icon-192.png', 192, svg(plate)], ['icon-512.png', 512, svg(plate)], ['icon-maskable.png', 512, full(20)], ['apple-touch-icon.png', 180, full(25)]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${drawing}`);
  await p.screenshot({ path: path.join(out, file), omitBackground: true });
  await p.close();
}

// The share picture is seen as a small card in a chat, so: what this is, very big, beside the names of all the minors.
// Nothing in it changes from one semester to the next.
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
await p.goto(`${base}/`, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  const names = [...document.querySelectorAll('.all tbody th a')].map((a) => a.textContent.trim()).sort();
  const el = document.createElement('div');
  el.id = 'share';
  el.innerHTML = `<div class="sh-t"><p class="sh-l">MinorMap</p><h1>${document.querySelector('h1').textContent}</h1><p class="sh-k">What each one takes, and which can be finished now. An unofficial student guide.</p></div><ul>${names.map((n) => `<li>${n}</li>`).join('')}</ul>`;
  document.body.replaceChildren(el);
});
await p.addStyleTag({ content: `
  body { display: block !important; min-height: 0 !important; overflow: hidden; }
  #share { position: fixed; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr) 456px; background: var(--ground); color: var(--ink); }
  .sh-t { display: flex; flex-direction: column; justify-content: space-between; padding: 46px 40px 48px 60px; }
  .sh-t > * { margin: 0; }
  .sh-l { font: 600 38px/1 var(--f-title); }
  .sh-t h1 { max-width: 6em; font-size: 104px; line-height: 1.04; letter-spacing: -0.015em; }
  .sh-k { max-width: 17.5em; font-size: 31px; line-height: 1.32; color: var(--ink-2); }
  #share ul { list-style: none; margin: 0; padding: 0 0 0 28px; height: 630px; display: grid; grid-auto-rows: 1fr; border-left: 1px solid var(--rule); }
  #share li { margin: 0; display: flex; align-items: center; border-bottom: 1px solid var(--rule); color: var(--link); font-size: 23px; font-weight: 600; line-height: 1; }
  #share li:last-child { border: 0; }` });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: path.join(out, 'og.png') });
await b.close();
console.log('Wrote og.png, favicon.svg, icon-192.png, icon-512.png, icon-maskable.png and apple-touch-icon.png to public/');
