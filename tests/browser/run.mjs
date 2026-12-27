// Drives the built site in a real browser, with the live site's security headers switched on.
//   npm run build:e2e && npm run test:e2e            all of it
//   npm run test:e2e -- hash planner                 only the named checks
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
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
async function open(url, { signedIn = false, setup, ...opts } = {}) {
  const c = await browser.newContext({ ...DESK, ...opts });
  if (signedIn) await c.addCookies([{ name: 'mm', value: 'good', url: SITE, httpOnly: true }, { name: 'mm-in', value: 'yes', url: SITE }]);
  const p = await c.newPage();
  p.errors = [];
  p.on('pageerror', (e) => { if (!/^Transition was/.test(e.message)) p.errors.push(e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/status of (404|500|503)/.test(m.text())) p.errors.push(m.text().slice(0, 200)); });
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
    const get = async (u) => { const r = await fetch(SITE + u); return { status: r.status, body: await r.text() }; };
    const [t, gone, none, health, map, threads, robots] = await Promise.all(['/community/thread/?id=101', '/community/thread/?id=999', '/nope/', '/api/health', '/sitemap.xml', '/sitemap-threads.xml', '/robots.txt'].map(get));
    ok('a shared thread link carries its title', t.status === 200 && /<title>Is the Data Science minor/.test(t.body) && /og:title" content="Is the Data Science minor/.test(t.body), t.status);
    ok('missing threads and pages are real 404s', gone.status === 404 && none.status === 404, [gone.status, none.status]);
    ok('health check', health.status === 200 && JSON.parse(health.body).ok, health);
    ok('sitemaps and robots.txt', /\/minors\/data-science\//.test(map.body) && !/styleguide|\/signin/.test(map.body) && /thread\/\?id=101/.test(threads.body) && /sitemap-threads/.test(robots.body), robots.body);
  },
  async compose() {
    const p = await open('/community/new/?kind=question&minor=data-science', { signedIn: true });
    await p.locator('#n-t').fill('How heavy is the CS F320 project?');
    await p.locator('#n-b').fill('Taking it next semester. How many hours a week did the project take?');
    await p.locator('#n-c').fill('CS F320');
    await p.locator('button.btn', { hasText: /Post|Ask|Share/ }).last().click();
    await p.waitForURL(/thread\/\?id=555/);
    const a = await lastCall(p, 'create_post');
    ok('a question can be posted', a.p_kind === 'question' && a.p_minor === 'data-science' && a.p_course === 'CS F320' && !p.errors.length, [a, p.errors]);
  },
  async thread() {
    const p = await open('/community/thread/?id=101', { signedIn: true });
    await p.waitForSelector('.reply');
    await p.locator('.reply button.help').first().click();
    const v = await lastCall(p, 'toggle_vote');
    const box = p.locator('textarea:visible').last();
    await box.fill('I spent about six hours a week on it.');
    await box.locator('xpath=ancestor::form').locator('button.btn').last().click();
    const r = await lastCall(p, 'create_reply');
    ok('answers can be voted for and written', v?.p_kind === 'reply' && r?.p_post == 101 && /six hours/.test(r.p_body) && !p.errors.length, [v, r, p.errors]);
    const w = await p.locator('.reply .av').first().evaluate((e) => e.getBoundingClientRect().width);
    ok('profile pictures have their size', w >= 30, w);
  },
  async deleted() {
    const p = await open('/community/thread/?id=777', { signedIn: true });
    await p.waitForSelector('.reply');
    const t = await text(p, '.th-main');
    ok('answers survive a deleted question', /Deleted question/.test(t) && /mostly maths/.test(t) && /closed to new replies/.test(t), t.slice(0, 200));
  },
  async hash() {
    const p = await open('/community/thread/?id=101#r11', { signedIn: true, viewport: { width: 390, height: 700 } });
    await p.waitForSelector('#r11.linked');
    await p.waitForTimeout(600);
    const top = await p.evaluate(() => document.getElementById('r11').getBoundingClientRect().top);
    ok('a link to an answer lands on it', top > 60 && top < 640, top);
  },
  async rate() {
    const p = await open('/courses/cs-f320/', { signedIn: true });
    await p.locator('#reviews').scrollIntoViewIfNeeded();
    await p.getByRole('button', { name: 'Rate this course' }).click();
    const f = p.locator('#reviews form');
    await f.locator('select').first().selectOption({ index: 1 });
    for (const n of ['difficulty', 'workload', 'grading', 'usefulness']) await f.locator(`input[type=radio][name*=${n}]`).nth(3).check({ force: true });
    await f.locator('input[type=radio][name*=rec]').first().click({ force: true });
    await f.getByRole('button', { name: 'Submit rating' }).click();
    const a = await lastCall(p, 'save_review');
    ok('a course can be rated', a?.p_target === 'CS F320' && a.p_difficulty === 4, a);
  },
  async filters() {
    const post = (t) => ({ id: 1, kind: 'discussion', title: t, body: 'x', author: null, anonymous: true, score: 0, reply_count: 0, created_at: new Date().toISOString(), last_activity_at: new Date().toISOString() });
    const p = await open('/community/', { setup: (c) => c.route('**/rpc/list_posts', async (r) => {
      const k = r.request().postDataJSON().p_kind;
      await new Promise((z) => setTimeout(z, k === 'question' ? 1000 : 50));
      await r.fulfill({ json: { total: 1, items: [post('FOR ' + k)] } }).catch(() => {});
    }) });
    await p.waitForSelector('.pc');
    await p.getByRole('tab', { name: 'Ask a senior' }).click();
    await p.waitForTimeout(80);
    await p.getByRole('tab', { name: 'Showcase' }).click();
    await p.waitForTimeout(1300);
    const t = await p.locator('.pc-t').allTextContents();
    ok('a slow old filter never replaces the new one', t.join() === 'FOR showcase', t);
  },
  async failures() {
    const p = await open('/courses/cs-f320/', { setup: (c) => c.route('**/rpc/related_posts', (r) => r.fulfill({ status: 500, json: { message: 'boom' } })) });
    await p.locator('#community').scrollIntoViewIfNeeded();
    await p.locator('#community').getByText('Try again').waitFor();
    ok('a loading failure is not shown as "nothing here"', !/No questions/i.test(await text(p, '#community')));
  },
  async closed() {
    const setup = (c) => c.route('**/api/auth/status', (r) => r.fulfill({ json: { google: false } }));
    const p = await open('/community/signin/', { setup });
    await p.getByText("isn't open yet").first().waitFor();
    ok('sign-in says so when it is switched off', !(await p.getByRole('button', { name: /Google/ }).count()));
  },
  async notices() {
    const p = await open('/community/me/', { signedIn: true });
    await p.waitForSelector('.nt li');
    ok('notifications are listed', (await p.locator('.nt li').count()) === 5);
    await p.fill('#ap-m', 'Please look again');
    await p.locator('#appeal button').click();
    await p.getByText('Sent. If a moderator').waitFor();
    ok('an appeal can be sent', (await lastCall(p, 'send_feedback'))?.p_kind === 'appeal');
    await p.evaluate(() => { sessionStorage.setItem('mm:chat:handbook', '[]'); localStorage.setItem('mm:draft:post', '{}'); });
    // Even when the server can't be reached.
    await p.route('**/api/auth/signout', (r) => r.abort());
    await p.getByRole('button', { name: /Sign out/ }).click();
    await p.waitForURL('**/community/');
    await p.waitForTimeout(400);
    const left = await p.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /chat|draft|mm:me/.test(k)));
    ok('signing out leaves nothing behind', !left.length && !(await p.evaluate(() => document.cookie)).includes('mm-in') && (await p.locator('[data-acct]').innerText()) === 'Sign in', left);
  },
  async moderation() {
    const p = await open('/community/mod/', { signedIn: true });
    await p.getByText('Messages (2)').waitFor();
    for (const s of await p.locator('.mod-log summary').all()) await s.click();
    const t = await text(p, '.mod-page');
    ok('moderators see reports, messages, history and errors', /The units look wrong/.test(t) && /quoting the handbook/.test(t) && /Automatic/.test(t) && /TypeError/.test(t), t.slice(0, 300));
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
  async assistant() {
    const p = await open('/assistant/', { signedIn: true });
    const ask = async (q) => { await p.fill('#ai-q', q); await p.keyboard.press('Enter'); };
    await ask('What is the core?');
    await p.waitForSelector('.ai-msg.bot.done');
    ok('answers cite the page', (await p.locator('.ai-msg.bot a.cite').first().getAttribute('href')) === '/sources/#p13');
    const one = await text(p, '.ai-left');
    await ask('OVERLOAD');
    await p.waitForSelector('.ai-note.bad');
    ok('a failed answer costs nothing', one === (await text(p, '.ai-left')), one);
    const before = await p.locator('.ai-msg.me').count();
    await p.getByRole('button', { name: 'Try again' }).click();
    await p.waitForSelector('.ai-note.bad');
    ok('Try again asks once', (await p.locator('.ai-msg.me').count()) === before && !p.errors.length, p.errors);
  },
  async planner() {
    const p = await open('/plan/roadmap/#data-science');
    await p.waitForSelector('.rm-card');
    const order = await p.locator('.rm-col .rm-code').allTextContents();
    const t = await text(p, '.rm');
    ok('the planner puts core courses first and says what it cannot check', order.indexOf('BITS F464') < order.indexOf('BITS F453') && /are examples/.test(t) && /What we couldn't check/.test(t), order);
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
    p = await open('/community/me/', { ...PHONE, signedIn: true });
    ok('the current tab is in view', await p.evaluate(() => { const a = document.querySelector('.cm-sub [aria-current]').getBoundingClientRect(); return a.left >= 0 && a.right <= innerWidth; }));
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
const pages = ['/', '/minors/', '/minors/data-science/', '/courses/', '/courses/cs-f320/', '/plan/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/plan/track/', '/tools/gpa/', '/tools/pyq/', '/guides/', '/guides/rules/', '/community/', '/community/thread/?id=101', '/community/ratings/', '/community/leaderboard/', '/community/new/', '/community/signin/', '/community/me/', '/community/mod/', '/community/u/?h=ledger-owl', '/assistant/', '/sources/', '/about/', '/contribute/', '/privacy/', '/nope/'];
for (const [name, opts] of [['desktop', DESK], ['phone', PHONE], ['dark', { ...DESK, colorScheme: 'dark', signedIn: true }]]) for (let i = 0; i < 3; i++) checks[`pages-${name}-${i + 1}`] = async () => {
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
  const bad = [], some = ['/', '/minors/data-science/', '/plan/match/', '/plan/fit/', '/assistant/', '/community/', '/community/ratings/', '/community/new/'];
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
