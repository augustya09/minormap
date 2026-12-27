// Drives the built site in a real browser, with the live site's security headers switched on.
//   npm run build:e2e && npm run test:e2e            all of it
//   npm run test:e2e -- hash planner                 only the named checks
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { mock } from './mock.mjs';
import { dist, SITE, startSite } from './site.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Axe = require('@axe-core/playwright').default;
mock.listen(9911, '127.0.0.1');
const stopSite = await startSite();

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────
const tmp = mkdtempSync(path.join(os.tmpdir(), 'minormap-'));
const PHONE = { viewport: { width: 360, height: 740 } }, DESK = { viewport: { width: 1280, height: 900 } };
const browser = await chromium.launch();
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(info) ?? ''); };
const check = new AsyncLocalStorage(); // the pages each check has open, so that a failure can say where it was
const stuckAt = (p) => `${p.url()} (still open: ${[...p.waiting].map((r) => `${r.method()} ${r.url()}`).join(', ') || 'nothing'})`;
/** A page in its own browser profile. */
async function open(url, { setup, ...opts } = {}) {
  const c = await browser.newContext({ ...DESK, ...opts });
  const p = await c.newPage();
  p.errors = [];
  p.on('pageerror', (e) => { if (!/^Transition was/.test(e.message)) p.errors.push(e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) p.errors.push(m.text().slice(0, 200)); });
  p.calls = [];
  p.on('request', (r) => { const m = r.url().match(/\/rpc\/([a-z_]+)/); if (m && r.method() === 'POST') p.calls.push({ fn: m[1], args: r.postDataJSON() }); });
  p.waiting = new Set(); check.getStore()?.push(p);
  p.on('request', (r) => { p.waiting.add(r); p.last = Date.now(); });
  for (const end of ['requestfinished', 'requestfailed']) p.on(end, (r) => { p.waiting.delete(r); p.last = Date.now(); });
  await setup?.(c, p);
  await p.goto(SITE + url);
  return p;
}
/** Waits until a page has asked for nothing for half a second. Playwright's own "networkidle" now and then never comes, with nothing open. */
async function quiet(p) {
  for (const end = Date.now() + 20000; p.waiting.size || Date.now() - p.last < 500; await p.waitForTimeout(50)) if (Date.now() > end) throw new Error('A page never went quiet.');
}
const lastCall = async (p, fn) => { for (let i = 0; i < 40; i++) { const c = p.calls.findLast((x) => x.fn === fn); if (c) return c.args; await p.waitForTimeout(50); } };
const text = (p, sel = 'main') => p.locator(sel).first().innerText();

// ── Checks ──────────────────────────────────────────────────────────────────────────────────
const checks = {
  async server() {
    const ask = async (u, method) => { const r = await fetch(SITE + u, method && { method, headers: { 'content-type': 'application/json' }, body: '{}' }); return { status: r.status, body: await r.text() }; };
    const [none, health, map, robots] = await Promise.all(['/nope/', '/api/health', '/sitemap.xml', '/robots.txt'].map((u) => ask(u)));
    ok('missing pages are real 404s', none.status === 404, none.status);
    ok('health check', health.status === 200 && JSON.parse(health.body).ok, health);
    ok('sitemap and robots.txt', /\/minors\/data-science\//.test(map.body) && !/styleguide/.test(map.body) && /\/sitemap\.xml/.test(robots.body), robots.body);
    const [open, ...shut] = await Promise.all([['/api/rpc/send_feedback', 'POST'], ['/api/rpc/heartbeat', 'POST'], ['/api/rpc/create_post', 'POST'], ['/api/auth/google']].map((a) => ask(...a)));
    ok('browsers reach the two database calls they need, and no others', open.status === 200 && shut.every((r) => r.status >= 400), [open, ...shut].map((r) => r.status));
  },
  /** Every link on every page leads to a page that exists, and to a place on it that does. */
  async links() {
    const root = path.join(dist, 'client'), pages = new Map();
    for (const f of readdirSync(root, { recursive: true })) if (f.endsWith('.html')) pages.set('/' + f.replace(/(^|\/)index\.html$/, '$1'), readFileSync(path.join(root, f), 'utf8'));
    const dead = new Set(), file = (u) => statSync(path.join(root, u), { throwIfNoEntry: false })?.isFile();
    let n = 0;
    for (const [from, html] of pages) for (const [, to] of html.matchAll(/\shref="([/#][^"]*)"/g)) {
      const [, p, , hash] = to.match(/^([^?#]*)(\?[^#]*)?(?:#(.*))?$/), at = p || from; n++;
      // The planning tools read what follows the # themselves.
      if (pages.has(at) ? hash && !/^\/(plan|courses)\/([a-z]+\/)?$/.test(at) && !pages.get(at).includes(` id="${hash}"`) : !file(at)) dead.add(`${from} → ${to}`);
    }
    ok('every link leads somewhere', n > 5000 && !dead.size, [n, ...dead].slice(0, 12));
    const out = new Set([...pages.values()].flatMap((html) => [...html.matchAll(/<a [^>]*?href="(https?:[^"]*)"/g)].map((m) => new URL(m[1]).host)));
    ok("links that leave the site go only to BITS, YouTube and Google's privacy policy", out.size > 0 && [...out].every((h) => /^((www|academic|library)\.bits-pilani\.ac\.in|www\.youtube\.com|policies\.google\.com)$/.test(h)), [...out]);
  },
  /** Videos play where they stand, and YouTube hears nothing before that. */
  async videos() {
    const rows = parse(readFileSync(new URL('../../src/content/videos.yaml', import.meta.url), 'utf8')), mine = rows.filter((v) => v.for.includes('CS F317')), asked = [];
    const setup = (c) => c.route(/youtube|google/, (r) => { asked.push({ url: r.request().url(), from: r.request().headers().referer }); return r.fulfill({ contentType: 'text/html', body: '<title>A player</title><button>Pause</button>' }); });
    const p = await open('/courses/cs-f317/', { setup }), screen = (i) => p.locator('.screen').nth(i), high = () => p.evaluate(() => document.documentElement.scrollHeight);
    await quiet(p);
    ok('a course shows its videos best first, and nothing is asked of YouTube yet', mine.length > 2 && (await p.locator('.screen strong').allTextContents()).join() === mine.map((v) => v.title).join() && !asked.length, [mine.map((v) => v.title), asked]);

    const box = await screen(0).boundingBox(), page = await high();
    await screen(0).getByRole('button').click(); await quiet(p);
    const f = await p.locator('.screen iframe').boundingBox(), on = await p.evaluate(() => [document.activeElement.nodeName, document.activeElement.title, location.pathname]);
    ok('pressing one plays it on the spot', asked.length === 1 && asked[0].url.startsWith(`https://www.youtube-nocookie.com/embed/videoseries?list=${mine[0].list}&autoplay=1`) && asked[0].from === SITE + '/'
      && f.width === box.width - 6 && f.height === box.height - 6 && f.height >= 200 && (await high()) === page && on.join() === `IFRAME,YouTube player: ${mine[0].title},/courses/cs-f317/`, [asked, f, box, page, await high(), on]);

    const playing = () => p.locator('.screen').evaluateAll((s) => s.map((x) => (x.querySelector('iframe') ? new URL(x.querySelector('iframe').src).searchParams.get('list') : getComputedStyle(x.querySelector('a')).visibility)).join());
    const seen = [];
    for (const [i, key] of [[1, 'Space'], [2, 'Enter']]) { await screen(i).getByRole('button').focus(); await p.keyboard.press(key); await p.waitForTimeout(100); seen.push(await playing()); }
    ok('the keyboard works too, and only one plays at a time', seen[0] === `visible,${mine[1].list},visible` && seen[1] === `visible,visible,${mine[2].list}`, seen);

    const [tab] = await Promise.all([p.context().waitForEvent('page'), screen(0).getByRole('button').click({ modifiers: ['ControlOrMeta'] })]);
    await tab.waitForURL(/youtube/); const kept = await playing();
    ok('asking for a new tab opens YouTube there', tab.url() === `https://www.youtube.com/playlist?list=${mine[0].list}` && kept === seen[1], [tab.url(), kept]);

    await p.context().setOffline(true); await screen(0).getByRole('button').focus();
    const still = async () => { for (let a, b = -1; ; ) { a = b; await p.waitForTimeout(150); b = await p.evaluate(() => scrollY); if (a === b) return b; } };
    const y = await still(); await p.keyboard.press('Space'); await p.locator('#toast.on').waitFor(); const after = await still();
    ok('offline, it says so and stays where it is', /offline/.test(await text(p, '#toast')) && (await playing()) === seen[1] && after === y, [await text(p, '#toast'), await playing(), y, after]);

    const q = await open('/courses/cs-f317/', { setup, javaScriptEnabled: false });
    const plain = await q.locator('.screen a').evaluateAll((a) => a.map((x) => [x.href, x.getAttribute('role')].join(' ')));
    ok('without JavaScript a video is a link to YouTube', plain.join() === mine.map((v) => `https://www.youtube.com/playlist?list=${v.list} `).join(), plain);
  },
  async report() {
    const p = await open('/courses/cs-f320/');
    await p.getByRole('button', { name: 'Report something wrong' }).click();
    await p.locator('dialog[open] textarea').fill('The units look wrong to me');
    await p.locator('dialog[open]').getByRole('button', { name: 'Send' }).click();
    await p.getByText('Sent. Thank you.').waitFor();
    const a = await lastCall(p, 'send_feedback');
    ok('visitors can report a mistake', a?.p_kind === 'problem' && a.p_page === '/courses/cs-f320/', a);
  },
  async planner() {
    const p = await open('/plan/roadmap/#data-science');
    await p.waitForSelector('.rm-card');
    const order = await p.locator('.rm-col .rm-code').allTextContents();
    const t = await text(p, '.rm');
    const core = ['BITS F464', 'CS F320', 'MATH F432'].map((c) => order.indexOf(c)), rest = order.map((_, i) => i).filter((i) => !core.includes(i));
    ok('the planner puts core courses first and says what it cannot check', core.every((i) => i >= 0 && rest.every((r) => i < r)) && /are examples/.test(t) && /What to check yourself/.test(t), order);

    const card = p.locator('.rm-card', { hasText: /Sem [12]/ }).first(), code = await card.getAttribute('data-card'); // one that runs in a single semester
    const sem = () => p.locator('.rm-col', { has: p.locator(`[data-card="${code}"]`) }).getAttribute('data-sem');
    const from = await sem(); await card.focus(); await p.keyboard.press('ArrowRight'); const to = await sem();
    ok('it says when a course is put in a semester it does not run in', from.slice(-1) !== to.slice(-1) && (await text(p, '.rm-foot')).includes(`${code} is in ${to}, but Pilani `), [code, from, to, await text(p, '.rm-foot')]);

    await p.getByRole('button', { name: 'Re-plan everything' }).click();
    const at = {};
    for (const c of ['Goa', 'Hyderabad']) { await p.getByLabel('Campus').selectOption(c); at[c] = await text(p, '.rm-foot'); }
    ok('it follows the campus', /haven't found any Goa timetables/.test(at.Goa) && /No clashes with PS-2, the timetables or/.test(at.Hyderabad), at);
    const plan = (q) => q.locator('.rm-col').evaluateAll((cols) => cols.map((c) => [c.dataset.sem, ...[...c.querySelectorAll('.rm-code')].map((x) => x.textContent)].join(' ')));
    await p.waitForFunction(() => /^#[\w-]+?--\w{5}1--/.test(location.hash)); // Hyderabad, in the link
    const mine = await plan(p), link = await p.evaluate(() => location.hash);
    const [now, old] = await Promise.all([link, link.replace(/^(#[\w-]+?--\w{5})\d--/, '$1--')].map(async (h) => { const q = await open('/plan/roadmap/' + h); await q.waitForSelector('.rm-card'); return [h, await q.locator('#rm-x').inputValue(), await plan(q)]; }));
    ok('a shared plan opens the same, and links from before there was a campus still work', now[1] === 'Hyderabad' && old[1] === 'Pilani' && old[0].length === link.length - 1 && [now, old].every((x) => x[2].join() === mine.join()), [mine, now, old]);
  },
  /** What BITS's timetables say, on the pages that use it. */
  async timetables() {
    const yaml = (f) => parse(readFileSync(new URL(`../../src/content/${f}.yaml`, import.meta.url), 'utf8'));
    const all = yaml('timetables'), tables = all.filter((t) => t.sem !== 'summer'), never = yaml('courses').find((c) => !all.some((t) => t.courses.includes(c.code)));
    const newest = (campus, sem) => tables.filter((t) => t.campus === campus && t.sem === sem).sort((a, b) => b.year - a.year)[0].courses;
    let p = await open('/courses/cs-f320/');
    const says = await text(p, '.says'), stops = await p.locator('.rg td.on').count(), listed = tables.filter((t) => t.courses.includes('CS F320')).length;
    ok('a course page says when it runs and shows the timetables behind it', stops === listed && [...says.matchAll(/(\d+) of \d+/g)].reduce((n, m) => n + +m[1], 0) === listed && await p.locator('.outs a').count() === 3, [says, stops, listed]);
    p = await open(`/courses/${never.code.toLowerCase().replace(' ', '-')}/`);
    ok('and says so when no timetable lists the course', /None of the timetables we have lists this course/.test(await text(p)) && await p.locator('.rg').count() === 0);
    p = await open('/minors/data-science/');
    const claim = +(await text(p, '#electives .prose')).match(/(\d+) runs? at Pilani/)[1];
    await p.getByRole('button', { name: 'Runs at Pilani' }).click();
    const shown = await p.locator('table.el tbody tr:visible td[data-l="Pilani"]').allTextContents();
    ok('electives can be cut down to what runs at a campus', shown.length === claim && shown.every((t) => /^(Sem [12]|Both)$/.test(t.trim())), [claim, shown]);
    p = await open('/courses/');
    const counts = [];
    for (const [campus, sem] of [['Pilani', 1], ['Hyderabad', 2]]) { await p.getByLabel('Runs at').selectOption({ label: `${campus}, Semester ${sem}` }); counts.push([await p.locator('#clist li:visible').count(), newest(campus, sem).length]); }
    ok('the course list can be cut down to one campus and semester', counts.every(([a, b]) => a === b && a > 0), counts);
  },
  async papers() {
    const html = (extra) => `<body style="font:22px/1.6 Georgia;padding:50px;background:#fff;color:#111"><h3>Birla Institute of Technology and Science, Pilani</h3><p>Second Semester 2023-24 Comprehensive Examination. Max marks: 80</p><p>Q1. Explain gradient descent and derive the update rule for logistic regression.</p><p>Q2. Compare decision trees with random forests. ${extra}</p></body>`;
    const g = await browser.newPage({ viewport: { width: 900, height: 1000 } });
    const f = (n) => path.join(tmp, n);
    await g.setContent(html('Explain the support vector machine.')); await g.pdf({ path: f('text.pdf'), format: 'A4' });
    await g.setContent(html('Describe gradient descent with momentum.')); const img = await g.screenshot({ type: 'jpeg', quality: 80 }); writeFileSync(f('photo.jpg'), img);
    await g.setContent(`<body style="margin:0"><img style="width:100%" src="data:image/jpeg;base64,${img.toString('base64')}"></body>`); await g.pdf({ path: f('scan.pdf'), format: 'A4' });
    const p = await open('/tools/pyq/');
    const outside = []; p.on('request', (r) => { if (!/^(http:\/\/127|blob|data)/.test(r.url())) outside.push(r.url()); });
    await p.setInputFiles('.pq-drop input', [f('text.pdf'), f('scan.pdf'), f('photo.jpg')]);
    await p.waitForFunction(() => !document.querySelector('.pq-busy') && document.querySelectorAll('.pq-in textarea').length === 3, null, { timeout: 90000 });
    const v = await p.locator('.pq-in textarea').evaluateAll((e) => e.map((x) => x.value));
    await p.getByRole('button', { name: 'Find the repeat topics' }).click();
    const terms = await p.locator('.pq-t').allTextContents();
    ok('PDFs, scans and photos are read on the device', v.every((x) => /gradient descent/i.test(x)) && terms.includes('gradient descent') && !terms.some((t) => /birla|semester/.test(t)) && !p.errors.length && !outside.length, { v: v.map((x) => x.slice(0, 80)), terms, errors: p.errors, outside });
  },
  async phone() {
    const fits = (p, sel) => p.evaluate((s) => { const x = document.querySelector(s); return x.scrollWidth - x.clientWidth; }, sel);
    let p = await open('/plan/compare/#data-science--finance', PHONE);
    await p.waitForSelector('.cmp-t');
    ok('two minors fit side by side on a phone', (await fits(p, '.cmp')) <= 0);
    p = await open('/', { ...PHONE, reducedMotion: 'reduce' });
    const spill = await p.locator('.metro-svg').evaluate((svg) => {
      const box = svg.closest('.metro-scroll').getBoundingClientRect();
      const seen = [...svg.querySelectorAll('rect, path, text')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
      return { left: Math.round(Math.min(...seen.map((r) => r.left)) - box.left), right: Math.round(box.right - Math.max(...seen.map((r) => r.right))) };
    });
    ok('the whole map fits on a phone', spill.left >= 0 && spill.right >= 0, spill);
    await p.getByRole('button', { name: /Zoom in/ }).click();
    ok('and can be zoomed', (await fits(p, '.metro-scroll')) > 400);
    p = await open('/minors/', { ...PHONE, isMobile: true, hasTouch: true });
    const chips = () => p.locator('.filters .chip').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return { on: e.getAttribute('aria-pressed') === 'true', look: getComputedStyle(e).backgroundColor, at: [r.left, r.top, r.width, r.height].map(Math.round).join() }; }));
    const before = await chips();
    await p.locator('[data-area]').first().tap(); await p.locator('.chip[data-heavy]').tap(); await p.waitForTimeout(400);
    const after = await chips(), looks = (on) => new Set(after.filter((c) => c.on === on).map((c) => c.look)).size;
    ok('filters ticked with a finger all look the same, and ticking moves nothing', after.filter((c) => c.on).length === 2 && looks(true) === 1 && looks(false) === 1 && after.every((c, i) => c.at === before[i].at), after);
  },
  async offline() {
    const p = await open('/');
    await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await p.waitForTimeout(500); await p.reload();
    const file = path.join(dist, 'client/search.json'), old = readFileSync(file, 'utf8');
    const count = () => p.evaluate(async () => (await (await fetch('/search.json')).json()).length);
    const a = await count(); writeFileSync(file, '[]'); let z; try { z = await count(); } finally { writeFileSync(file, old); }
    ok('the search list updates for returning visitors', a > 200 && z === 0, [a, z]);
    await p.goto(SITE + '/minors/'); await p.waitForTimeout(200);
    await p.context().setOffline(true);
    await p.goto(SITE + '/minors/'); const seen = await text(p, 'h1');
    await p.goto(SITE + '/about/').catch(() => {}); const unseen = await text(p, 'h1');
    ok('visited pages open offline, others explain why not', seen === 'All minors' && /offline/.test(unseen), [seen, unseen]);
  },
};
// Every kind of page: no accessibility problems, no script errors, nothing wider than the screen.
const pages = ['/', '/minors/', '/minors/data-science/', '/minors/aeronautics/', '/courses/', '/courses/cs-f320/', '/courses/fin-f242/', '/plan/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/plan/track/', '/tools/gpa/', '/tools/pyq/', '/guides/', '/guides/minors-101/', '/guides/rules/', '/guides/deadlines/', '/guides/myths/', '/guides/glossary/', '/guides/show-it/', '/sources/', '/about/', '/contribute/', '/privacy/', '/nope/'];
for (const [name, opts] of [['desktop', DESK], ['phone', PHONE], ['dark', { ...DESK, colorScheme: 'dark' }]]) for (let i = 0; i < 3; i++) checks[`pages-${name}-${i + 1}`] = async () => {
  const bad = [], mine = pages.filter((_, k) => k % 3 === i);
  for (const u of mine) {
    const p = await open(u, { ...opts, reducedMotion: 'reduce' });
    await quiet(p);
    const { violations } = await new Axe({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (violations.length || p.errors.length || wide > 0) bad.push({ u, axe: violations.map((v) => `${v.id} ${v.nodes[0].html.slice(0, 80)}`), errors: p.errors, wide });
    await p.context().close();
  }
  ok(`${mine.length} pages are clean (${name})`, !bad.length, bad);
};
// Nothing the reader can see moves while a page loads on a slow line. 0.1 is the usual limit for this score; ours is 0.05.
for (const [name, opts] of [['phone', PHONE], ['desktop', DESK]]) checks[`steady-${name}`] = async () => {
  const bad = [], some = ['/', '/minors/data-science/', '/courses/cs-f320/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/tools/gpa/'];
  await Promise.all([0, 1].map(async (half) => {
    for (const u of some.filter((_, i) => i % 2 === half)) {
      const p = await open(u, { ...opts, setup: async (c, p) => {
        const line = await c.newCDPSession(p); await line.send('Network.enable');
        await line.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 });
        await p.addInitScript(() => {
          window.moves = [];
          const name = (n) => `${n?.nodeName.toLowerCase()} "${(n?.textContent ?? '').trim().slice(0, 30)}"`;
          new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.moves.push({ score: e.value, at: Math.round(e.startTime), what: e.sources.map((s) => `${name(s.node)} from ${Math.round(s.previousRect.top)} to ${Math.round(s.currentRect.top)}`) }); }).observe({ type: 'layout-shift', buffered: true });
        });
      } });
      await quiet(p); await p.waitForTimeout(200);
      const moves = await p.evaluate(() => window.moves), score = moves.reduce((n, m) => n + m.score, 0);
      if (score > 0.05) bad.push({ u, score: score.toFixed(3), moves });
      await p.context().close();
    }
  }));
  ok(`${some.length} pages stay still while they load (${name})`, !bad.length, bad);
};

const only = process.argv.slice(2);
const unknown = only.filter((k) => !checks[k]);
if (unknown.length) { console.log(`Unknown: ${unknown.join(', ')}. Choose from: ${Object.keys(checks).join(', ')}`); failed++; }
const queue = Object.entries(checks).filter(([k]) => !only.length || only.includes(k));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job; (job = queue.shift());) {
    const pages = [];
    try { await check.run(pages, job[1]); } catch (e) { ok(job[0], false, `${e.message.slice(0, 400)} At: ${pages.filter((p) => !p.isClosed()).map(stuckAt).join('; ')}`); }
  }
}));
await browser.close();
stopSite(); mock.close(); mock.closeAllConnections();
rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
