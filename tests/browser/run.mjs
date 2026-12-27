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
const yaml = (f) => parse(readFileSync(new URL(`../../src/content/${f}.yaml`, import.meta.url), 'utf8'));
/** What Pilani's newest timetable for a semester lists, and whether a course is in either of the two. */
const newest = (sem) => yaml('timetables').filter((t) => t.campus === 'Pilani' && t.sem === sem).sort((a, b) => b.year - a.year)[0].courses;
const runs = (code) => [1, 2].some((sem) => newest(sem).includes(code));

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
    const mine = yaml('videos').filter((v) => v.for.includes('CS F317')), asked = [];
    const setup = (c) => c.route(/youtube|google/, (r) => { asked.push({ url: r.request().url(), from: r.request().headers().referer }); return r.fulfill({ contentType: 'text/html', body: '<title>A player</title><button>Pause</button>' }); });
    const p = await open('/courses/cs-f317/', { setup }), screen = (i) => p.locator('.screen').nth(i), high = () => p.evaluate(() => document.documentElement.scrollHeight);
    await quiet(p);
    ok('a course shows its videos best first, and nothing is asked of YouTube yet', mine.length > 2 && (await p.locator('.screen strong').allTextContents()).join() === mine.map((v) => v.title).join() && !asked.length, [mine.map((v) => v.title), asked]);

    const box = await screen(0).boundingBox(), page = await high();
    await screen(0).getByRole('button').click(); await quiet(p);
    const f = await p.locator('.screen iframe').boundingBox(), on = await p.evaluate(() => [document.activeElement.nodeName, document.activeElement.title, location.pathname]);
    ok('pressing one plays it on the spot', asked.length === 1 && asked[0].url.startsWith(`https://www.youtube-nocookie.com/embed/videoseries?list=${mine[0].list}&autoplay=1`) && asked[0].from === SITE + '/'
      && f.width === box.width - 2 && f.height === box.height - 2 && f.height >= 200 && (await high()) === page && on.join() === `IFRAME,YouTube player: ${mine[0].title},/courses/cs-f317/`, [asked, f, box, page, await high(), on]);

    const playing = () => p.locator('.screen').evaluateAll((s) => s.map((x) => (x.querySelector('iframe') ? new URL(x.querySelector('iframe').src).searchParams.get('list') : getComputedStyle(x.querySelector('a')).visibility)).join());
    const seen = [];
    for (const [i, key] of [[1, 'Space'], [2, 'Enter']]) { await screen(i).getByRole('button').focus(); await p.keyboard.press(key); await p.waitForTimeout(100); seen.push(await playing()); }
    ok('the keyboard works too, and only one plays at a time', seen[0] === `visible,${mine[1].list},visible` && seen[1] === `visible,visible,${mine[2].list}`, seen);

    // Ours to get right: leaving the press alone. Opening the tab is the browser's own job, so the press stops here.
    await p.evaluate(() => addEventListener('click', (e) => { window.left = [!e.defaultPrevented, e.target.closest('a').href]; e.preventDefault(); }, { once: true }));
    await screen(0).getByRole('button').click({ modifiers: ['ControlOrMeta'] });
    const left = await p.evaluate(() => window.left);
    ok('asking for a new tab is left to the browser, and the link is right', left?.[0] && left[1] === `https://www.youtube.com/playlist?list=${mine[0].list}` && (await playing()) === seen[1], [left, await playing()]);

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
    ok('the planner puts core courses first and says what it cannot check', core.every((i) => i >= 0 && rest.every((r) => i < r)) && /are only examples/.test(t) && /handbook doesn't say what you need before/.test(t), order);

    const card = p.locator('.rm-card', { hasText: /Semester [12]/ }).first(), code = await card.getAttribute('data-card'); // one that runs in a single semester
    const sem = () => p.locator('.rm-col', { has: p.locator(`[data-card="${code}"]`) }).getAttribute('data-sem');
    const from = await sem(); await card.focus(); await p.keyboard.press('ArrowRight'); const to = await sem();
    ok('it says when a course is put in a semester it does not run in', from.slice(-1) !== to.slice(-1) && (await text(p, '.rm-foot')).includes(`${code} is in ${to}, but Pilani `), [code, from, to, await text(p, '.rm-foot')]);

    await p.getByLabel('PS-2 semester').selectOption('3-1'); const away = await text(p, '.rm-foot');
    await p.getByRole('button', { name: 'Lay it out again' }).click(); const again = await text(p, '.rm-foot');
    ok('it says when a course is in the PS-2 semester, and laying it out again moves it', /is in 3-1, the semester you're away on PS-2/.test(away) && /No clashes with PS-2, the timetables or/.test(again), [away, again]);

    await p.getByRole('button', { name: 'More options' }).click(); await p.getByLabel('Degree length').selectOption('5');
    const plan = (q) => q.locator('.rm-col').evaluateAll((cols) => cols.map((c) => [c.dataset.sem, ...[...c.querySelectorAll('.rm-code')].map((x) => x.textContent)].join(' ')));
    await p.waitForFunction(() => /^#[\w-]+?--5\w{4}--/.test(location.hash)); // five years, in the link
    const mine = await plan(p), link = await p.evaluate(() => location.hash);
    // For a few days the options ended with a campus.
    const [now, old] = await Promise.all([link, link.replace(/^(#[\w-]+?--\w{5})--/, '$11--')].map(async (h) => { const q = await open('/plan/roadmap/' + h); await q.waitForSelector('.rm-card'); return [h, await q.locator('#rm-y').inputValue(), await plan(q)]; }));
    ok('a shared plan opens the same, and so do older links', old[0].length === link.length + 1 && mine.length > 6 && [now, old].every((x) => x[1] === '5' && x[2].join() === mine.join()), [mine, now, old]);
  },
  /** What BITS's timetables say, on the pages that use it. */
  async timetables() {
    const all = yaml('timetables'), tables = all.filter((t) => t.campus === 'Pilani' && t.sem !== 'summer'), never = yaml('courses').find((c) => !all.some((t) => t.courses.includes(c.code)));
    const row = (p, name) => p.getByRole('region', { name, exact: true });
    let p = await open('/courses/cs-f320/');
    const says = await row(p, 'When it runs').innerText(), listed = tables.filter((t) => t.courses.includes('CS F320')).length;
    ok('a course page says when it runs, and in how many timetables', /Both semesters\. It's in/.test(says) && [...says.matchAll(/(\d+) of \d+/g)].reduce((n, m) => n + +m[1], 0) === listed, [says, listed]);
    ok('and points to the library for its past papers', new URL(await row(p, 'Past papers').getByRole('link').first().getAttribute('href')).host === 'library.bits-pilani.ac.in');
    p = await open(`/courses/${never.code.toLowerCase().replace(' ', '-')}/`);
    ok('it says so when no timetable lists the course', /^When it runs\s+Not listed\. It isn't in any timetable since/.test(await row(p, 'When it runs').innerText()), await row(p, 'When it runs').innerText());
    p = await open('/minors/data-science/');
    const codes = yaml('minors/data-science').electives.flatMap((e) => (Array.isArray(e) ? e : e.options)), el = row(p, 'Electives');
    const seen = async () => (await el.locator('tbody tr:visible code').allTextContents()).sort().join(), before = await seen(), rest = codes.filter((c) => !runs(c));
    await el.locator('summary').click();
    ok('a minor shows the electives that run now, and folds the others away', before === codes.filter(runs).sort().join() && (await seen()) === [...codes].sort().join() && rest.length > 0 && (await el.locator('summary').innerText()).startsWith(`${rest.length} more that`), [before, await seen(), rest]);
    p = await open('/courses/');
    const counts = [];
    for (const sem of [1, 2]) { await p.getByLabel('Runs in').selectOption(`${sem}`); counts.push([await p.locator('#clist li:visible').count(), newest(sem).length]); }
    ok('the course list can be cut down to one semester', counts.every(([a, b]) => a === b && a > 0), counts);
    await p.getByLabel('Runs in').selectOption(''); await p.locator('#cq').fill('csf320');
    ok('and searched by code', (await p.locator('#clist li:visible').allInnerTexts()).map((t) => t.slice(0, 7)).join() === 'CS F320', await p.locator('#clist li:visible').count());
  },
  /** Each planning tool, used the way a student would use it. */
  async tools() {
    let p = await open('/plan/match/');
    await p.waitForSelector('.mm-o');
    for (let i = 0; i < 8; i++) {
      await p.getByRole('progressbar', { name: `Question ${i + 1} of 8` }).waitFor(); await p.locator('.mm-o').first().click();
      const next = p.getByRole('button', { name: 'Next' }); if (await next.count()) await next.click();
    }
    await p.getByRole('heading', { name: 'Your best matches' }).waitFor();
    const top = await p.locator('.mm-top a').evaluateAll((a) => a.map((x) => x.getAttribute('href').split('/')[2])), three = await p.getByRole('link', { name: 'Compare the top three' }).getAttribute('href'), others = await p.locator('.mm-rest li').count();
    await p.reload(); await p.getByRole('heading', { name: 'Your best matches' }).waitFor();
    ok('eight answers give three matches, and they are still there next time', new Set(top).size === 3 && others === 13 && three === `/plan/compare/#${top.join('--')}`, [top, others, three]);
    await p.getByRole('button', { name: 'Start again' }).click(); await p.getByRole('button', { name: /flip through/ }).click();
    for (let i = 0; i < 16; i++) { await p.locator('.sw-card').focus(); await p.keyboard.press(i % 5 ? 'ArrowLeft' : 'ArrowRight'); }
    await p.getByRole('heading', { name: 'You kept 4' }).waitFor();
    ok('flipping through the minors keeps the ones you chose', await p.locator('.mm-kept li').count() === 4);

    await p.goto(SITE + three); await p.waitForSelector('.cmp-t');
    const heads = () => p.locator('.cmp-t thead th').allTextContents().then((t) => t.slice(1));
    const names = await heads(); await p.getByLabel('Third minor').selectOption(''); const two = await heads();
    ok('two or three minors can be compared, and the link follows', names.length === 3 && two.join() === names.slice(0, 2).join() && await p.evaluate(() => location.hash) === `#${top.slice(0, 2).join('--')}`, [names, two]);

    p = await open('/plan/fit/#data-science'); await p.waitForSelector('.fit-row');
    const adds = (name) => p.locator('.fit-row', { has: p.locator('strong', { hasText: new RegExp(`^${name}$`) }) }).locator('summary > span:last-child').innerText();
    const sets = Object.fromEntries(await p.locator('.fit-row').evaluateAll((l) => l.map((x) => [x.querySelector('strong').textContent, [...x.querySelectorAll('.fr-list li')].map((li) => [li.querySelector('code').textContent, /Not running now/.test(li.textContent)])])));
    const bad = readdirSync(new URL('../../src/content/minors', import.meta.url)).map((f) => yaml(`minors/${f.slice(0, -5)}`)).filter((m) => {
      const has = (s) => (Array.isArray(s) ? s : s.options), set = sets[m.name], live = m.electives.filter((s) => has(s).some(runs)), extra = m.electives.flatMap(has).filter((c) => !runs(c));
      return set.length < m.requirement.courses || set.some(([c, off]) => off === runs(c)) || (live.length > Math.max(2, m.requirement.courses - m.core.length) && set.some(([c]) => extra.includes(c)));
    });
    ok('the fit checker marks what is not running, and suggests electives that are', !bad.length && Object.values(sets).flat().some((c) => c[1]), bad.map((m) => [m.name, sets[m.name]]));
    const was = await adds('Data Science'); await p.locator('#fit-q').fill('csf320'); await p.locator('.fit-list').first().getByLabel(/CS F320/).check();
    const now = await adds('Data Science'); await p.getByLabel('One of my degrees is Computer Science').check(); const cs = await adds('Computing and Intelligence');
    await p.reload(); await p.waitForSelector('.fit-row');
    ok('the fit checker counts what your degree already covers, and remembers it', /^\d courses, \d+ units$/.test(was) && parseInt(now) === parseInt(was) - 1 && cs === 'Not open to you' && await adds('Data Science') === now && await p.locator('.fit-row[open]').count() === 1, [was, now, cs]);

    await p.goto(SITE + '/plan/track/#finance'); await p.waitForSelector('.tr');
    const core = p.getByRole('region', { name: 'Core courses' }), left = p.getByRole('region', { name: "What's left" }), first = await core.locator('code').first().innerText();
    await core.getByRole('checkbox').first().check(); await p.getByLabel(`Grade in ${first}`).selectOption('B');
    ok('the tracker ticks off what is done', /Every core course\s*1 of \d/.test(await left.innerText()) && /A GPA of 4.5 or more\s*8.00/.test(await left.innerText()) && await left.locator('li.ok').count() === 1, await left.innerText());
    await p.goto(SITE + '/tools/gpa/'); await p.waitForSelector('#gp-m');
    const mine = p.getByRole('region', { name: 'Your minor' }), sum = p.getByRole('region', { name: 'Your CGPA' });
    ok('and the GPA tool picks the grades up', await p.locator('#gp-m').inputValue() === 'finance' && /^8\.00\s+Yes, above 4\.5, over 3 units/.test(await mine.locator('.gp-out').innerText()), await mine.locator('.gp-out').innerText());
    await sum.locator('summary').click();
    for (const [i, u, g] of [[1, 3, 'A'], [2, 4, 'B']]) { await p.getByLabel(`Course ${i} units`).fill(`${u}`); await p.getByLabel(`Course ${i} grade`).selectOption(g); }
    await p.getByLabel('CGPA so far').fill('7.5'); await p.getByLabel('Units so far').fill('40');
    ok('and works out a new CGPA', /This semester\s+8\.86\s+New CGPA\s+7\.70/.test(await sum.locator('.gp-out').innerText()), await sum.locator('.gp-out').innerText()); // 62/7, and (62 + 300)/47
    ok('no script errors in the tools', !p.errors.length, p.errors);
  },
  /** Search, light and dark, a visitor's own links and the countdown. */
  async extras() {
    const p = await open('/courses/cs-f320/');
    await p.keyboard.press('Control+k'); await p.locator('#pal-q').fill('macine lerning'); await p.locator('#pal-list a').first().waitFor();
    const found = await p.locator('#pal-list a').first().innerText(); await p.keyboard.press('Enter'); await p.waitForURL((u) => u.pathname !== '/courses/cs-f320/');
    ok('search forgives typos and opens with the keyboard', /Machine Learning/.test(found), [found, p.url()]);
    await p.goto(SITE + '/courses/cs-f320/');
    const ground = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor), light = await ground();
    await p.locator('#theme').click(); await p.waitForTimeout(600); const dark = await ground(); await p.reload();
    ok('dark mode can be switched on, and stays on', light !== dark && await ground() === dark, [light, dark]);
    await p.locator('summary', { hasText: 'Your own links' }).click();
    await p.getByLabel('Link', { exact: true }).fill('https://example.com/notes'); await p.getByLabel('Label', { exact: true }).fill('Midsem notes'); await p.getByRole('button', { name: 'Save on this device' }).click();
    await p.reload(); const kept = p.locator('.ml-list a'); const saved = [await kept.count(), await kept.first().getAttribute('href'), await kept.first().textContent()];
    await p.locator('.ml-list button').first().click();
    ok("a visitor's own links stay on the device until they are removed", saved.join() === '1,https://example.com/notes,Midsem notes' && await kept.count() === 0, saved);
    await p.goto(SITE + '/guides/deadlines/');
    const day = (n) => p.evaluate((n) => { const d = new Date(Date.now() + n * 864e5); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); }, n);
    await p.locator('#dl-date').fill(await day(12)); await p.reload(); const soon = await text(p, '.dl-out');
    await p.getByRole('button', { name: 'Clear' }).click();
    ok('the countdown counts to a date, and can be cleared', soon === '12 days to go.' || soon === '13 days to go.', soon);
    ok('and leaves nothing behind', await text(p, '.dl-out') === '' && !p.errors.length, p.errors);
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
    const rows = await p.locator('.pq-bars li').evaluateAll((l) => l.map((x) => [x.children[0].textContent, x.children[2].textContent])), terms = rows.map((r) => r[0]);
    ok('PDFs, scans and photos are read on the device', v.every((x) => /gradient descent/i.test(x)) && rows.some((r) => r.join() === 'gradient descent,3 of 3 papers') && !terms.some((t) => /birla|semester/.test(t)) && !p.errors.length && !outside.length, { v: v.map((x) => x.slice(0, 80)), rows, errors: p.errors, outside });
  },
  async phone() {
    const fits = (p, sel) => p.evaluate((s) => { const x = document.querySelector(s); return x.scrollWidth - x.clientWidth; }, sel);
    let p = await open('/plan/compare/#data-science--finance', PHONE);
    await p.waitForSelector('.cmp-t');
    ok('two minors fit side by side on a phone', (await fits(p, '.cmp')) <= 0);
    p = await open('/', { ...PHONE, reducedMotion: 'reduce' });
    const spill = await p.locator('.metro-svg').evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      const seen = [...svg.querySelectorAll('rect, path:not(.hit), text')].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
      return { left: Math.min(...seen.map((r) => r.left)) - box.left, right: box.right - Math.max(...seen.map((r) => r.right)), under: box.bottom - Math.max(...seen.map((r) => r.bottom)), small: Math.min(...[...svg.querySelectorAll('.name')].map((e) => parseFloat(getComputedStyle(e).fontSize) * svg.getScreenCTM().a)) };
    });
    ok('the whole map fits on a phone, with names you can read', spill.left >= -0.5 && spill.right >= -0.5 && spill.under >= -0.5 && spill.small >= 12, spill);
    p = await open('/', { ...PHONE, isMobile: true, hasTouch: true });
    const line = p.locator('.metro .tm').first(), bar = p.locator('.metro-pick');
    await line.tap(); await bar.waitFor(); const named = [p.url(), await bar.innerText(), await bar.getAttribute('href')];
    await line.tap(); await p.waitForURL(/\/minors\/[a-z-]+\/$/);
    ok('one tap on a line names it, a second opens it', named[0] === SITE + '/' && p.url() === SITE + named[2] && named[1].includes(await text(p, 'h1 span:last-child')), [named, p.url()]);
    p = await open('/minors/', { ...PHONE, isMobile: true, hasTouch: true });
    const chips = () => p.locator('.areas .chip').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return { on: e.getAttribute('aria-pressed') === 'true', look: getComputedStyle(e).backgroundColor, at: [r.left, r.top, r.width, r.height].map(Math.round).join() }; }));
    const before = await chips(), all = await p.locator('.mrow:visible').count();
    await p.locator('.areas .chip').nth(1).tap(); await p.waitForTimeout(400);
    const after = await chips(), looks = (on) => new Set(after.filter((c) => c.on === on).map((c) => c.look)).size, left = await p.locator('.mrow:visible').count();
    ok('an area picked with a finger is the only one that looks picked, and nothing moves', after.findIndex((c) => c.on) === 1 && after.filter((c) => c.on).length === 1 && looks(false) === 1 && after[1].look !== after[0].look && after.every((c, i) => c.at === before[i].at), after);
    ok('and only its minors are left', all === 16 && left > 0 && left < all && (await p.locator('li[data-areas]:visible').evaluateAll((l) => l.every((x) => x.dataset.areas.split(' ').includes('computing')))), [all, left]);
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
const pages = ['/', '/minors/', '/minors/data-science/', '/minors/aeronautics/', '/minors/english-studies/', '/minors/physics/', '/courses/', '/courses/cs-f320/', '/courses/fin-f242/', '/plan/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/plan/track/', '/tools/gpa/', '/tools/pyq/', '/guides/', '/guides/minors-101/', '/guides/rules/', '/guides/deadlines/', '/guides/myths/', '/guides/glossary/', '/guides/show-it/', '/sources/', '/about/', '/contribute/', '/privacy/', '/styleguide/', '/nope/'];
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
