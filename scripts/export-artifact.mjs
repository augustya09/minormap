// Turns the static build (dist/) into a self-contained folder that works from any sub-path or a sandboxed
// viewer: every root-absolute link becomes relative, directory links get index.html, and each page learns
// where the site root is (data-root) so scripts build links the same way. Also renders a share image.
// Usage: node scripts/export-artifact.mjs [out-dir]   (default: artifact/)
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const dist = path.resolve('dist');
const out = path.resolve(process.argv[2] || 'artifact');
const SKIP = new Set(['sw.js']); // service workers can't run in a sandboxed frame

await fs.rm(out, { recursive: true, force: true });
await fs.cp(dist, out, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) });

// The viewer reserves names that start with "_", so _astro/ becomes assets/ and _x files lose the underscore.
await fs.rename(path.join(out, '_astro'), path.join(out, 'assets'));
const renames = [['_astro/', 'assets/']];
for (const f of await fs.readdir(path.join(out, 'assets'))) {
  if (f.startsWith('_')) { await fs.rename(path.join(out, 'assets', f), path.join(out, 'assets', 'u' + f)); renames.push([f, 'u' + f]); }
}
async function fixNames(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { await fixNames(p); continue; }
    if (!/\.(html|css|js|json)$/.test(p)) continue;
    let t = await fs.readFile(p, 'utf8'), changed = false;
    for (const [a, b] of renames) if (t.includes(a)) { t = t.split(a).join(b); changed = true; }
    if (changed) await fs.writeFile(p, t);
  }
}
await fixNames(out);

async function* walk(d) {
  for (const e of await fs.readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}
const ATTR = /(\s(?:href|src|component-url|renderer-url|before-hydration-url|action|poster)=")\/(?!\/)([^"]*)"/g;
let pages = 0, links = 0;
for await (const f of walk(out)) {
  if (f.endsWith('.css')) {
    const css = await fs.readFile(f, 'utf8');
    const rel = path.relative(path.dirname(f), out).split(path.sep).join('/');
    await fs.writeFile(f, css.replace(/url\(\/(?!\/)/g, `url(${rel ? rel + '/' : './'}`));
    continue;
  }
  if (!f.endsWith('.html')) continue;
  pages++;
  const prefix = path.relative(path.dirname(f), out).split(path.sep).join('/');
  const root = prefix ? prefix + '/' : './';
  let html = await fs.readFile(f, 'utf8');
  html = html.replace(ATTR, (_, a, rest) => {
    links++;
    let [p, hash] = rest.split('#');
    if (p === '' || p.endsWith('/')) p += 'index.html';
    return `${a}${root}${p}${hash !== undefined ? '#' + hash : ''}"`;
  });
  html = html.replace(/url\(\/(?!\/)/g, `url(${root}`);
  html = html.replace('data-root="/"', `data-root="${root}" data-ix="1"`);
  if (path.relative(out, f) === 'index.html') html = html.replace('</title>', '</title>\n<link rel="artifact-thumbnail" href="og.png">');
  await fs.writeFile(f, html);
}
console.log(`Exported ${pages} pages (${links} links rewritten) to ${path.relative(process.cwd(), out)}/`);

// Share image: the home page's first screen at 1200x630, if a browser is available.
try {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await p.goto('file://' + path.join(out, 'index.html'), { waitUntil: 'load' });
  await p.addStyleTag({ content: '.hero{padding-top:28px!important} .stats,.hero-cta,.kicker,header.top,.map-band .section-head{display:none!important} .hero-h{font-size:64px!important} .lede{font-size:18px!important}' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, 'og.png') });
  await fs.copyFile(path.join(out, 'og.png'), path.join(dist, 'og.png'));
  await b.close();
  console.log('Wrote og.png');
} catch (e) {
  console.log('Skipped the share image (no browser available):', e.message.split('\n')[0]);
}
