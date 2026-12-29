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
import { MOVED } from '../../integrations/moved.mjs';
import { HOME, OLD_HOME } from '../../src/lib/address.mjs';
import { dist, SITE, startSite } from './site.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Axe = require('@axe-core/playwright').default;
mock.listen(9911, '127.0.0.1');
const stopSite = await startSite();

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────
const tmp = mkdtempSync(path.join(os.tmpdir(), 'minor-pilani-'));
const PHONE = { viewport: { width: 360, height: 740 } }, DESK = { viewport: { width: 1280, height: 900 } };
const browser = await chromium.launch();
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(info) ?? ''); };
const check = new AsyncLocalStorage(); // the pages each check has open, so that a failure can say where it was
const stuckAt = (p) => `${p.url()} (still open: ${[...p.waiting].map((r) => `${r.method()} ${r.url()}`).join(', ') || 'nothing'})`;
/** A page in its own browser profile. */
async function open(url, { setup, on = browser, ...opts } = {}) {
  const c = await on.newContext({ ...DESK, ...opts });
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
/** Waits until a page has stopped scrolling. */
const still = async (p) => { for (let y = -1, now, n = 0; n < 40; n++) { now = await p.evaluate(() => scrollY); if (now === y) return; y = now; await p.waitForTimeout(120); } };
const lastCall = async (p, fn) => { for (let i = 0; i < 40; i++) { const c = p.calls.findLast((x) => x.fn === fn); if (c) return c.args; await p.waitForTimeout(50); } };
const text = (p, sel = 'main') => p.locator(sel).first().innerText();
const yaml = (f) => parse(readFileSync(new URL(`../../src/content/${f}.yaml`, import.meta.url), 'utf8'));
/** What Pilani's newest timetable for a semester lists, and whether a course is in either of the two. */
const newest = (sem) => yaml('timetables').filter((t) => t.campus === 'Pilani' && t.sem === sem).sort((a, b) => b.year - a.year)[0].courses;
const runs = (code) => [1, 2].some((sem) => newest(sem).includes(code));
const minors = readdirSync(new URL('../../src/content/minors', import.meta.url)).map((f) => ({ id: f.slice(0, -5), ...yaml(`minors/${f.slice(0, -5)}`) }));
/** The courses that can fill one place in a minor. */
const has = (s) => (Array.isArray(s) ? s : s.options);
const courseAt = (code) => `/courses/${code.toLowerCase().replace(' ', '-')}/`;
/** One line of a contents page. */
const line = (p, name) => p.locator('.ln', { has: p.locator('summary > :is(h2, h3)', { hasText: new RegExp(`^${name}$`) }) });
const answer = (p, name) => line(p, name).locator('.ans').first().innerText();
const planIn = (p) => p.locator('.rm-col').evaluateAll((cols) => cols.map((c) => [c.dataset.sem, ...[...c.querySelectorAll('.rm-code')].map((x) => x.textContent)].join(' ')));
/** What visitors to the old site have saved, and the links they've shared. */
const OLDER = JSON.parse(readFileSync(new URL('./from-minormap.json', import.meta.url), 'utf8'));

// ── Checks ──────────────────────────────────────────────────────────────────────────────────
const checks = {
  async server() {
    const ask = async (u, method) => { const r = await fetch(SITE + u, method && { method, headers: { 'content-type': 'application/json' }, body: '{}' }); return { status: r.status, body: await r.text() }; };
    const [none, health, map, robots] = await Promise.all(['/nope/', '/api/health', '/sitemap.xml', '/robots.txt'].map((u) => ask(u)));
    ok('missing pages are real 404s', none.status === 404, none.status);
    ok('health check', health.status === 200 && JSON.parse(health.body).ok, health);
    const listed = new Set([...map.body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]).pathname)), gone = Object.keys(MOVED).filter((u) => listed.has(u + '/'));
    const due = [...minors.map((m) => `/minors/${m.id}/`), ...yaml('courses').map((c) => courseAt(c.code))].filter((u) => !listed.has(u));
    ok('sitemap and robots.txt', !due.length && !gone.length && /\/sitemap\.xml/.test(robots.body), [listed.size, due, gone, robots.body]);
    const lost = [];
    await Promise.all(Object.entries(MOVED).flatMap(([from, to]) => [from, from + '/'].map(async (u) => {
      const r = await fetch(SITE + u, { redirect: 'manual' }), [at, id] = to.split('#'), end = await fetch(SITE + at, { redirect: 'manual' });
      if (r.status !== 301 || new URL(r.headers.get('location'), SITE).href !== SITE + to || end.status !== 200 || (id && !(await end.text()).includes(` id="${id}"`))) lost.push([u, r.status, r.headers.get('location'), end.status]);
    })));
    ok('every address a page used to have opens the page that took its place', !lost.length, lost);
    const [open, ...shut] = await Promise.all([['/api/rpc/send_feedback', 'POST'], ['/api/rpc/heartbeat', 'POST'], ['/api/rpc/create_post', 'POST'], ['/api/auth/google']].map((a) => ask(...a)));
    ok('browsers reach the two database calls they need, and no others', open.status === 200 && shut.every((r) => r.status >= 400), [open, ...shut].map((r) => r.status));
  },
  /** Every link on every page leads to a page that exists, and to a place on it that does. */
  async links() {
    const root = path.join(dist, 'client'), pages = new Map();
    for (const f of readdirSync(root, { recursive: true })) if (f.endsWith('.html')) pages.set('/' + f.replace(/(^|\/)index\.html$/, '$1'), readFileSync(path.join(root, f), 'utf8'));
    const dead = new Set(), file = (u) => statSync(path.join(root, u), { throwIfNoEntry: false })?.isFile();
    let n = 0;
    for (const [from, html] of pages) for (const [, to] of html.matchAll(/\s(?:href|src)="([/#][^"]*)"/g)) {
      const [, p, , hash] = to.match(/^([^?#]*)(\?[^#]*)?(?:#(.*))?$/), at = p || from; n++;
      // The planning tools read what follows the # themselves.
      if (pages.has(at) ? hash && !/^\/plan\/([a-z]+\/)?$/.test(at) && !pages.get(at).includes(` id="${hash}"`) : !file(at)) dead.add(`${from} → ${to}`);
    }
    ok('every link and picture leads somewhere', n > 6000 && !dead.size, [n, ...dead].slice(0, 12));
    const out = new Set([...pages.values()].flatMap((html) => [...html.matchAll(/<a [^>]*?href="(https?:[^"]*)"/g)].map((m) => new URL(m[1]).host)));
    ok("links that leave the site go only to BITS, The Curve, YouTube, the papers on Google Drive and Google's privacy policy", out.size > 0 && [...out].every((h) => /^((www|academic|library)\.bits-pilani\.ac\.in|curve\.thepilani\.online|www\.youtube\.com|(drive|drive\.usercontent|policies)\.google\.com)$/.test(h)), [...out]);
    const said = [...pages].filter(([, html]) => /MinorMap/i.test(html.replaceAll(OLD_HOME, ''))).map(([u]) => u);
    ok('no page still uses the old name', !said.length, said.slice(0, 5));
    const names = yaml('papers').flatMap((c) => c.files.map((f) => f.file)), told = [...pages].filter(([, html]) => names.some((f) => html.includes(f)) || /[\w.]+@(gmail|pilani|goa|hyderabad)\./.test(html)).map(([u]) => u);
    ok('no page gives away what a paper’s file is called, or anyone’s email address', names.length > 0 && !told.length, told.slice(0, 5));
  },
  /** The home page: a shelf with one book out, and no more than that to read. */
  async shelf() {
    let p = await open('/', { reducedMotion: 'reduce' });
    const out = () => p.locator('.book.out').evaluateAll((l) => l.map((b) => b.id.slice(2))), now = () => p.locator('#now .say').innerText(), book = (id) => p.locator(`#b-${id} .pull`);
    const seen = await p.locator('.book').evaluateAll((l) => l.map((b) => [b.id.slice(2), b.hasAttribute('data-ok'), !!b.querySelector('.slip'), b.querySelector('.off')?.textContent ?? '']));
    const can = (m) => m.core.every((s) => has(s).some(runs)) && m.electives.filter((s) => has(s).some(runs)).length >= Math.max(2, m.requirement.courses - m.core.length);
    ok('every minor is on the shelf, and the ones that can’t be finished now have a slip in them and say why', seen.length === minors.length && seen.every(([id, on, slip, why]) => { const c = can(minors.find((m) => m.id === id)); return on === c && slip === !c && !!why === !c; }), seen);
    const first = await out();
    ok('one book is out, and it can be finished now', first.length === 1 && can(minors.find((m) => m.id === first[0])) && (await now()) === minors.find((m) => m.id === first[0]).pitch, first);

    const [a, b] = ['finance', 'pep', 'physics'].filter((id) => id !== first[0]);
    await book(a).hover(); await p.waitForFunction((id) => document.querySelector('.book.out')?.id === `b-${id}`, a);
    ok('a mouse resting on a book takes it out and puts the other back', (await out()).join() === a && (await now()) === minors.find((m) => m.id === a).pitch, await out());
    await p.mouse.move(5, 5); await book(b).focus(); await p.keyboard.press('ArrowRight'); const right = await out(); await p.keyboard.press('ArrowLeft'); const left = await out();
    ok('so do the arrow keys', right.length === 1 && right[0] !== b && left.join() === b && await p.evaluate(() => document.activeElement.closest('.book').id) === `b-${b}`, [right, left]);
    await p.keyboard.press('Enter'); await p.waitForURL(`${SITE}/minors/${b}/`); await p.goBack();
    ok('Enter opens it, and coming back finds it still out', (await out()).join() === b, await out());
    ok('no script errors on the shelf', !p.errors.length, p.errors);

    p = await open('/', { hasTouch: true }); const id = (await out())[0] === a ? b : a;
    await book(id).tap(); const at = p.url(); await p.waitForFunction((x) => document.querySelector('.book.out')?.id === `b-${x}`, id); await p.waitForTimeout(400); await book(id).tap(); await p.waitForURL(`${SITE}/minors/${id}/`);
    ok('with a finger the first press takes a book out and the next one opens it', at === SITE + '/', at);

    p = await open('/', { javaScriptEnabled: false });
    ok('without JavaScript one stands open, and every book is still a link', (await out()).length === 1 && await p.locator('.pull[href^="/minors/"]').count() === minors.length);
  },
  /** Videos play where they stand, and YouTube hears nothing before that. */
  async videos() {
    const mine = yaml('videos').filter((v) => v.for.includes('CS F317')), asked = [], plain = (t) => t.replaceAll('\u00a0', ' ');
    const setup = (c) => c.route(/youtube|google/, (r) => { asked.push({ url: r.request().url(), from: r.request().headers().referer }); return r.fulfill({ contentType: 'text/html', body: '<title>A player</title><button>Pause</button>' }); });
    const p = await open('/courses/cs-f317/', { setup, viewport: { width: 1280, height: 620 }, reducedMotion: 'reduce' }), card = (i) => p.locator('.vids a').nth(i);
    await quiet(p);
    ok('a course shows its videos best first, and nothing is asked of YouTube yet', mine.length > 2 && plain((await p.locator('.vids strong').allTextContents()).join()) === mine.map((v) => v.title).join() && !asked.length, [mine.map((v) => v.title), asked]);

    /** Which cards are open, and which video plays under each. */
    const playing = () => p.locator('.vids li').evaluateAll((l) => l.map((x) => { const f = x.querySelector('a[aria-expanded="true"] + iframe'); return f ? new URL(f.src).searchParams.get('list') : x.querySelector('iframe, [aria-expanded="true"]') ? 'broken' : '-'; }).join());
    /** Where the open card and its player are: is all of them on the screen, below the header and above the other cards? */
    const seen = () => p.evaluate(() => { const li = document.querySelector('.vids li:has(iframe)').getBoundingClientRect(), bar = document.querySelector('header.top').getBoundingClientRect().bottom, rest = [...document.querySelectorAll('.vids li:not(:has(iframe))')].map((x) => x.getBoundingClientRect().top); return li.top >= bar && li.bottom <= innerHeight && rest.every((y) => y >= li.bottom); });
    await card(0).click(); await quiet(p);
    const f = await p.locator('.vids iframe').boundingBox(), on = await p.evaluate(() => [document.activeElement.nodeName, document.activeElement.title, location.pathname]);
    ok('pressing one plays it right there, all of it in sight', asked.length === 1 && asked[0].url.startsWith(`https://www.youtube-nocookie.com/embed/videoseries?list=${mine[0].list}&autoplay=1`) && asked[0].from === SITE + '/'
      && f.height >= 200 && f.width / f.height > 1.5 && await seen() && (await playing()) === `${mine[0].list},-,-` && plain(on.join()) === `IFRAME,YouTube player: ${mine[0].title},/courses/cs-f317/`, [asked, f, await seen(), await playing(), on]);

    const got = [];
    for (const [i, key] of [[1, 'Space'], [2, 'Enter']]) { await card(i).focus(); await p.keyboard.press(key); await p.waitForTimeout(100); got.push(await playing(), await seen()); }
    ok('the keyboard works too, and only one plays at a time', got.join(' ') === `-,${mine[1].list},- true -,-,${mine[2].list} true`, got);

    // Ours to get right: leaving the press alone. Opening the tab is the browser's own job, so the press stops here.
    await p.evaluate(() => addEventListener('click', (e) => { window.left = [!e.defaultPrevented, e.target.closest('a').href]; e.preventDefault(); }, { once: true }));
    await card(0).click({ modifiers: ['ControlOrMeta'] });
    const left = await p.evaluate(() => window.left);
    ok('asking for a new tab is left to the browser, and the link is right', left?.[0] && left[1] === `https://www.youtube.com/playlist?list=${mine[0].list}` && (await playing()) === got[2], [left, await playing()]);
    await card(2).click(); const shut = await playing();
    await card(1).click(); await line(p, 'Watch').locator('summary').click(); await p.waitForFunction(() => !document.querySelector('.vids iframe'), null, { timeout: 2000 }).catch(() => {}); const folded = await playing(); await line(p, 'Watch').locator('summary').click();
    ok('pressing it again closes it, and so does folding the line away', shut === '-,-,-' && folded === '-,-,-' && await p.locator('iframe').count() === 0, [shut, folded]);

    await p.context().setOffline(true); await card(0).focus(); await p.keyboard.press('Space'); await p.locator('#toast.on').waitFor();
    ok('offline, it says so and nothing opens', /offline/.test(await text(p, '#toast')) && (await playing()) === '-,-,-', [await text(p, '#toast'), await playing()]);

    const alone = await open('/courses/cs-f320/', { setup }); await alone.locator('.vids a').click();
    const wide = await alone.locator('.vids :is(.card, iframe)').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().width));
    ok('and a video that is the only one gets the full width, with its bar', wide.length === 2 && wide[0] === wide[1] && wide[0] > 500, wide);
    const q = await open('/courses/cs-f317/', { setup, javaScriptEnabled: false });
    const bare = await q.locator('.vids a').evaluateAll((a) => a.map((x) => [x.href, x.getAttribute('role')].join(' ')));
    ok('without JavaScript a video is a link to YouTube', bare.join() === mine.map((v) => `https://www.youtube.com/playlist?list=${v.list} `).join(), bare);
  },
  /** Old papers open where they stand, in Google's viewer, and Google hears nothing before that. */
  async reader() {
    const mine = yaml('papers').find((c) => c.courses.includes('CS F212')).files, asked = [], view = (f) => `https://drive.google.com/file/d/${f.id}/preview`;
    const is = (exam, year, sem, has) => mine.find((f) => f.exam === exam && f.year === year && f.sem === sem && f.has === has && !f.title && !f.away);
    const setup = (c) => c.route(/google/, (r) => { asked.push({ url: r.request().url(), from: r.request().headers().referer }); return r.fulfill({ contentType: 'text/html', body: '<html lang="en"><title>A viewer</title><main><h1>Page 1</h1></main></html>' }); });
    const p = await open('/courses/cs-f212/', { setup, viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' }), sheet = (name) => p.getByRole('link', { name, exact: true }), press = (name) => p.locator('#reader').getByRole('button', { name, exact: true }).click();
    await quiet(p);
    const hrefs = await p.locator('#papers .sheet').evaluateAll((l) => l.map((a) => a.href));
    ok('every file a course has is on its page once, and nothing is asked of Google yet', hrefs.length === mine.length && mine.every((f) => hrefs.some((h) => h.includes(f.id))) && !asked.length, [hrefs.length, mine.length, asked]);

    /** What the reader shows: the exam, when, the files from left to right, the pressed buttons and the address. */
    const now = () => p.evaluate(() => { const d = document.getElementById('reader'), f = [...d.querySelectorAll('iframe')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left); return !d.open ? 'shut' : [d.querySelector('h2').textContent, d.querySelector('#rd-w').textContent, f.map((x) => x.src).join(' + '), [...d.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent).join('+'), location.hash].join(' | '); });
    const [q24, a24, q23, c24] = [is('midsem', 2024, 2), is('midsem', 2024, 2, 'answers'), is('midsem', 2023, 2), is('compre', 2024, 2)], at = (what, when, f, on, hash) => `${what} | CS F212, ${when} | ${f} | ${on} | ${hash}`;
    const here = async (name) => { await sheet(name).scrollIntoViewIfNeeded(); await still(p); return p.evaluate(() => scrollY); }; // a press on something out of sight brings it into view first
    await line(p, 'Past papers').locator('summary').first().click(); const y = await here('Midsem, Semester 2, 2024-25: Paper'), n = await p.evaluate(() => history.length);
    await sheet('Midsem, Semester 2, 2024-25: Paper').click(); await quiet(p);
    const box = await p.locator('#reader iframe').boundingBox();
    ok('pressing one opens it over the page, as large as the window allows, and Google isn’t told where from', (await now()) === at('Midsem', 'Semester 2, 2024-25', view(q24), 'Paper', '#midsem-2024-2') && asked.length === 1 && asked[0].from === undefined && box.width === 1280 && box.height > 640, [await now(), asked, box]);
    await press('Answers'); const answers = await now(); await press('Side by side'); const both = await now(); await press('Paper'); const alone = await now();
    ok('its answers are one press away, or beside it', answers === at('Midsem', 'Semester 2, 2024-25', view(a24), 'Answers', '#midsem-2024-2-answers') && both === at('Midsem', 'Semester 2, 2024-25', `${view(q24)} + ${view(a24)}`, 'Paper+Answers+Side by side', '#midsem-2024-2-answers') && alone === at('Midsem', 'Semester 2, 2024-25', view(q24), 'Paper', '#midsem-2024-2'), [answers, both, alone]);
    await press('Older: Semester 2, 2023-24'); const older = await now(), get = await p.locator('#rd-d').getAttribute('href'); await press('Newer: Semester 2, 2024-25'); await press('Newer: Semester 2, 2025-26'); const end = await p.locator('#rd-n').isDisabled();
    ok('the same exam a semester earlier or later is too, up to the newest, and so is the file itself', older === at('Midsem', 'Semester 2, 2023-24', view(q23), 'Paper', '#midsem-2023-2') && get === `https://drive.usercontent.google.com/download?id=${q23.id}&export=download` && end, [older, get, end]);
    await p.goBack(); await p.waitForFunction(() => !document.getElementById('reader').open); await still(p); await p.waitForTimeout(350);
    ok('the way back leads to the page, just where you left it', new URL(p.url()).hash === '' && (await p.evaluate(() => scrollY)) === y && (await p.evaluate(() => history.length)) === n + 1 && await p.locator('iframe').count() === 0, [p.url(), y, await p.evaluate(() => scrollY)]);

    const y2 = await here('Compre, Semester 2, 2024-25: Paper'); await sheet('Compre, Semester 2, 2024-25: Paper').focus(); await p.keyboard.press('Enter'); const keyed = await now(), inside = await p.evaluate(() => document.activeElement.id); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    ok('the keyboard opens and closes it, and is back where it was', keyed === at('Compre', 'Semester 2, 2024-25', view(c24), 'Paper', '#compre-2024-2') && inside === 'rd-h' && (await now()) === 'shut' && await p.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Compre, Semester 2, 2024-25: Paper' && new URL(p.url()).hash === '' && (await p.evaluate(() => scrollY)) === y2, [keyed, inside, await now(), p.url()]);
    await p.evaluate(() => addEventListener('click', (e) => { window.left = [!e.defaultPrevented, e.target.closest('a').href]; e.preventDefault(); }, { once: true }));
    await sheet('Compre, Semester 2, 2024-25: Paper').click({ modifiers: ['ControlOrMeta'] }); const left = await p.evaluate(() => window.left);
    ok('asking for a new tab is left to the browser, and the link is right', left?.[0] && left[1] === view(c24) && (await now()) === 'shut', left);
    await p.context().setOffline(true); await sheet('Compre, Semester 2, 2024-25: Paper').click(); await p.locator('#toast.on').waitFor();
    ok('offline, it says so and nothing opens', /offline/.test(await text(p, '#toast')) && (await now()) === 'shut', [await text(p, '#toast'), await now()]);
    ok('no script errors in the reader', !p.errors.length, p.errors);

    const from = await open('/courses/cs-f212/#midsem-2024-2-answers', { setup, viewport: { width: 1280, height: 720 } }); await quiet(from);
    const sent = await from.evaluate(() => [document.getElementById('reader').open, document.querySelector('#reader iframe')?.src, document.getElementById('papers').open]); await from.getByRole('button', { name: 'Close' }).click(); await from.waitForTimeout(400);
    ok('a link to one paper opens it, and closing it leaves you at the course’s papers', sent.join() === `true,${view(a24)},true` && from.url() === `${SITE}/courses/cs-f212/` && await from.locator('#papers').evaluate((d) => d.open && d.getBoundingClientRect().top < innerHeight), [sent, from.url()]);

    const small = await open('/courses/cs-f212/#midsem-2024-2', { setup, ...PHONE, hasTouch: true }); await quiet(small);
    const fits = await small.evaluate(() => { const d = document.getElementById('reader'), r = [...d.querySelectorAll('button, a, iframe')].filter((e) => e.checkVisibility()).map((e) => [e.textContent || e.title || e.id, e.getBoundingClientRect()]); return { out: r.filter(([, b]) => b.left < 0 || b.right > innerWidth || b.bottom > innerHeight).map(([t]) => t), low: r.filter(([, b]) => b.height < 40).map(([t]) => t), page: Math.round(r.at(-1)[1].height), two: document.getElementById('rd-2').checkVisibility() }; });
    ok('on a phone everything in it fits, and the paper gets most of the screen', !fits.out.length && !fits.low.length && fits.page > 600 && !fits.two, fits);
    const poor = []; for (const [u, opts] of [['/courses/cs-f212/#midsem-2024-2', PHONE], ['/courses/ece-f212/#tutorial-2024-1-tutorial-1', DESK], ['/courses/econ-f211/#compre-2018-2-part-a-answers', PHONE]]) {
      const q = await open(u, { setup, ...opts }); await quiet(q); if (!await q.locator('#reader').isVisible()) poor.push([u, 'is shut']);
      const { violations } = await new Axe({ page: q }).include('#reader').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); poor.push(...violations.map((v) => [u, v.id, v.nodes[0].html.slice(0, 120)])); await q.context().close();
    }
    ok('and it has no accessibility problems, with two files or twenty', !poor.length, poor);

    const zip = yaml('papers').flatMap((c) => c.files.map((f) => ({ ...f, of: c.courses[0] }))).find((f) => /\.zip$/i.test(f.file)), z = await open(courseAt(zip.of), { setup }); await unfold(z);
    await z.evaluate(() => addEventListener('click', (e) => { window.left = [!e.defaultPrevented, e.target.closest('a').href]; e.preventDefault(); }, { once: true })); await z.locator(`.sheet.zip[href*="${zip.id}"]`).click();
    ok('a zip, which has nothing to show, only downloads', (await z.evaluate(() => window.left)).join() === `true,https://drive.usercontent.google.com/download?id=${zip.id}&export=download` && !await z.evaluate(() => document.getElementById('reader').open), await z.evaluate(() => window.left));
    const bare = await open('/courses/cs-f212/', { setup, javaScriptEnabled: false }), plain = await bare.locator('#papers .sheet').evaluateAll((l) => l.map((a) => a.href));
    ok('without JavaScript a paper is a link to that viewer', plain.includes(view(q24)) && !await bare.locator('#reader').isVisible(), plain.slice(0, 3));
  },
  /** All the papers on one page: by minor, by course. */
  async library() {
    const old = new Map(yaml('papers').flatMap((c) => c.courses.map((x) => [x, c.files]))), sum = (codes) => new Set(codes.flatMap((c) => old.get(c) ?? []).map((f) => f.id)).size, of = (m) => [...new Set([...m.core, ...m.electives].flatMap(has))];
    const p = await open('/papers/', { reducedMotion: 'reduce' }), on = () => p.locator('.tray').evaluateAll((l) => l.filter((x) => x.checkVisibility()).map((x) => x.id).join());
    const books = await p.locator('[data-book]').evaluateAll((l) => l.map((a) => [a.dataset.book, parseInt(a.querySelector('span').textContent)]));
    ok('every minor lies in the case with how many files it has', books.length === minors.length && books.every(([id, n]) => n === sum(of(minors.find((m) => m.id === id)))), books);
    const start = await on(), lede = await text(p, '.lede'); await p.locator('[data-book="finance"]').click(); const picked = [await on(), new URL(p.url()).hash, await p.locator('[aria-current="true"][data-book]').getAttribute('data-book'), await p.evaluate(() => document.activeElement.id)];
    ok('pressing one shows its courses', start === 'most' && lede.startsWith(sum([...old.keys()]).toLocaleString('en-IN')) && picked.join() === 'finance,#finance,finance,finance-h', [start, lede, picked]);
    const fin = minors.find((m) => m.id === 'finance'), links = await p.locator('#finance .cs li > a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), none = await p.locator('#finance .none a').allTextContents(), due = of(fin).filter((c) => old.has(c));
    ok('each leads to its papers, and the ones that have none are named', links.length === new Set(due.map((c) => old.get(c))).size && links.every((h) => /^\/courses\/[a-z]+-[a-z]\d+\/#papers$/.test(h)) && none.length > 0 && none.every((c) => !old.has(c)), [links, none]);
    await p.locator('#finance .cs li > a').first().click(); await p.waitForURL(/#papers$/); await still(p); const there = await p.locator('#papers').evaluate((d) => [d.open, d.getBoundingClientRect().top > 0, d.getBoundingClientRect().top < 200]); await p.goBack(); await p.waitForURL(/papers\/#finance$/);
    ok('a course opens at its papers, and coming back finds the same minor open', there.every(Boolean) && (await on()) === 'finance', [there, await on()]);
    await p.goBack(); const home = await on(); await p.locator('#pq').fill('csf212'); const hit = [await on(), await p.locator('#found li:visible .no').allTextContents(), await text(p, '#found-h')]; await p.locator('#pq').fill('zzz'); const miss = await text(p, '#found-h'); await p.locator('#pq').fill('');
    ok('a search looks through all of them', home === 'most' && hit.join() === 'found,CS F212,1 course' && /Nothing matches/.test(miss) && (await on()) === 'most', [home, hit, miss, await on()]);
    const small = await open('/papers/', PHONE); await small.locator('#pm').selectOption('physics'); const phy = await small.locator('.tray').evaluateAll((l) => l.filter((x) => x.checkVisibility()).map((x) => x.id).join());
    ok('on a phone the minors are a list to choose from', phy === 'physics' && !await small.locator('.case').isVisible() && new URL(small.url()).hash === '#physics', phy);
    const bare = await open('/papers/#physics', { ...PHONE, javaScriptEnabled: false }); ok('without JavaScript the books are links that work', await bare.locator('#physics').isVisible() && !await bare.locator('#most').isVisible() && await bare.locator('.case').isVisible() && !await bare.locator('.ask').isVisible());
    await p.locator('[data-open-search]').click(); await p.locator('#pal-q').fill('database systems pyq'); const found = p.locator('#pal-list a').first(); await found.waitFor(); const to = await found.getAttribute('href');
    ok('and the site’s own search knows what a pyq is', to === '/courses/cs-f212/#papers' && !p.errors.length && !small.errors.length, [to, p.errors, small.errors]);
  },
  /** The marks behind each grade, as the page shows them and as the file has them. */
  async grades() {
    const LETTERS = ['A', 'A-', 'B', 'B-', 'C', 'C-', 'D', 'E'], all = new Map(yaml('grades').map((g) => [g.course, g])), [c, ...older] = all.get('CS F320').classes;
    let p = await open('/courses/cs-f320/#grades');
    const got = LETTERS[c.from.findIndex((n) => n !== null && c.avg >= n)], shown = await p.locator('.cut-x span').evaluateAll((l) => l.map((x) => [x.firstChild.textContent, x.lastChild.textContent, x.className].join(' ').trim()));
    ok('a link to its grades opens that line, with the marks each grade took', shown.join() === c.from.flatMap((n, i) => (n === null ? [] : [`${LETTERS[i]} ${n}${LETTERS[i] === got ? ' on' : ''}`])).join() && (await answer(p, 'Grades')) === `Average marks got a ${got}` && (await text(p, '.cut-b strong')) === `${Math.round(c.avg)}`, shown);
    const high = await p.locator('.cut-b i').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().height)), rule = await p.locator('.cut-b span').evaluate((x) => x.parentElement.getBoundingClientRect().bottom - x.getBoundingClientRect().bottom), given = c.from.filter((n) => n !== null);
    ok('each book is as tall as its marks, and the line is at the average', high.every((h, i) => Math.abs(h / high[0] - given[i] / given[0]) < 0.02) && Math.abs(rule / high[0] - c.avg / given[0]) < 0.03, [high, rule]);
    ok('older semesters are in a table, and the source is one press away', await p.locator('.cut-t tbody tr').count() === older.length && await line(p, 'Grades').getByRole('link', { name: /The Curve/ }).getAttribute('href') === 'https://curve.thepilani.online/course/CS-F320');
    const none = yaml('courses').find((x) => !all.has(x.code)), small = [...all.values()].find((g) => !g.classes.length);
    for (const [code, say] of [[none.code, /has nothing on this course/], [small.course, /too small for the numbers to mean much/]]) {
      p = await open(courseAt(code) + '#grades');
      ok(`it says so when there are none to show (${code})`, (await answer(p, 'Grades')) === 'No marks to show' && say.test(await line(p, 'Grades').locator('.ln-b').innerText()) && !await p.locator('.cut').count());
    }
    p = await open('/minors/physics/'); await line(p, 'What average marks get').locator('summary').click();
    const piles = await p.locator('.piles > ul > li').evaluateAll((l) => l.map((x) => [x.querySelector('b').firstChild.textContent, [...x.querySelectorAll('a')].map((a) => a.firstChild.textContent)])), wrong = [];
    for (const [g, codes] of piles) for (const code of codes) { const k = all.get(code).classes[0]; if (LETTERS[k.from.findIndex((n) => n !== null && k.avg >= n)] !== g || !runs(code)) wrong.push([g, code]); }
    const most = Math.max(...piles.map(([, l]) => l.length)), total = piles.reduce((n, [, l]) => n + l.length, 0);
    ok('a minor piles its courses up by the grade that average marks got', total > 12 && !wrong.length && (await answer(p, 'What average marks get')) === `${piles.filter(([, l]) => l.length === most).map(([g]) => g).join(' or ')} in ${most} of ${total} courses`, [piles, wrong]);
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
    ok('the planner puts core courses first and says what it cannot check', core.every((i) => i >= 0 && rest.every((r) => i < r)) && /are only examples/.test(t) && /bulletin doesn't say what you need before/.test(t), order);

    const card = p.locator('.rm-card', { hasText: /Semester [12]/ }).first(), code = await card.getAttribute('data-card'), foot = async () => (await text(p, '.rm-foot')).replaceAll('\u00a0', ' '); // one that runs in a single semester
    const sem = () => p.locator('.rm-col', { has: p.locator(`[data-card="${code}"]`) }).getAttribute('data-sem');
    const from = await sem(); await card.focus(); await p.keyboard.press('ArrowRight'); const to = await sem();
    ok('it says when a course is put in a semester it does not run in', from.slice(-1) !== to.slice(-1) && (await foot()).includes(`${code} is in ${to}, but Pilani `), [code, from, to, await foot()]);

    await p.getByLabel('PS-2 semester').selectOption('3-1'); const away = await foot();
    await p.getByRole('button', { name: 'Lay it out again' }).click(); const again = await foot();
    ok('it says when a course is in the PS-2 semester, and laying it out again moves it', /is in 3-1, the semester you're away on PS-2/.test(away) && /No clashes with PS-2, the timetables or your unit limit/.test(again), [away, again]);

    await p.getByRole('button', { name: 'More options' }).click(); await p.getByLabel('Degree length').selectOption('5');
    await p.waitForFunction(() => /^#[\w-]+?--5\w{4}--/.test(location.hash)); // five years, in the link
    const mine = await planIn(p), link = await p.evaluate(() => location.hash), q = await open('/plan/roadmap/' + link); await q.waitForSelector('.rm-card');
    ok('a shared plan opens the same', mine.length > 6 && await q.locator('#rm-y').inputValue() === '5' && (await planIn(q)).join() === mine.join(), [link, mine, await planIn(q)]);
    const lost = [];
    // For a few days the options ended with a campus.
    for (const { hash, plan } of OLDER.links) for (const h of [hash, hash.replace(/^(#[\w-]+?--\w{5})--/, '$11--')]) { const o = await open('/plan/roadmap/' + h); await o.waitForSelector('.rm-card'); if ((await planIn(o)).join() !== plan.join()) lost.push([h, plan, await planIn(o)]); await o.close(); }
    ok('and so does one shared when the site was MinorMap', !lost.length, lost);
  },
  /** What Pilani's timetables say, on the pages that use it. */
  async timetables() {
    const tables = yaml('timetables').filter((t) => t.campus === 'Pilani' && t.sem !== 'summer'), never = yaml('courses').find((c) => !yaml('timetables').some((t) => t.courses.includes(c.code)));
    let p = await open('/courses/cs-f320/'); await line(p, 'When it has run').locator('summary').click(); await line(p, 'Past papers').locator('summary').first().click();
    const dots = await p.locator('.when .dot').count(), listed = tables.filter((t) => t.courses.includes('CS F320')).length;
    ok('a course page says when it runs, and every semester it has run', (await text(p, '.say')) === '3 units, in both semesters' && dots === listed && dots > 5, [await text(p, '.say'), dots, listed]);
    ok('and points to the library for papers newer than ours', new URL(await line(p, 'Past papers').getByRole('link', { name: /^library/ }).getAttribute('href')).host === 'library.bits-pilani.ac.in');
    p = await open(courseAt(never.code)); await line(p, 'When it has run').locator('summary').click();
    ok('it says so when no timetable lists the course', /not running now/.test(await text(p, '.say')) && (await answer(p, 'When it has run')) === 'Never listed' && /It isn't in any Pilani timetable since/.test(await line(p, 'When it has run').innerText()), await line(p, 'When it has run').innerText());

    p = await open('/minors/data-science/'); await line(p, 'Electives').locator('summary').first().click();
    const m = minors.find((x) => x.id === 'data-science'), all = (places) => places.flatMap(has).sort().join(), live = m.electives.filter((s) => has(s).some(runs)), rest = m.electives.length - live.length, rows = async (name) => (await line(p, name).locator('.cs :is(.no, .or a):visible').allTextContents()).sort().join();
    const core = await rows('Core courses'), before = await rows('Electives'), more = line(p, 'Electives').locator('details');
    const say = await more.locator('summary').innerText(); await more.locator('summary').click(); const after = await rows('Electives');
    ok('a minor shows its core courses, then the electives that run now, and folds the others away', core === all(m.core) && before === all(live) && after === all(m.electives) && rest > 0 && say.startsWith(`${rest} more`), [core, before, after, say]);
    p = await open('/minors/water-and-sanitation/');
    ok("a minor that can't be finished now says so before its courses, and why", /You can't finish it with the courses running now\. Neither of its core courses is running\./.test(await text(p, '.note')) && await p.locator('.note').evaluate((n) => !!(n.compareDocumentPosition(document.querySelector('.toc')) & Node.DOCUMENT_POSITION_FOLLOWING)), await text(p, 'main'));
  },
  /** The list of courses: a cabinet of drawers, one open at a time, and three ways to cut it down. */
  async catalogue() {
    const all = yaml('courses').map((c) => c.code), kinds = [...new Set(all.map((c) => c.split(' ')[0]))].sort();
    const p = await open('/courses/', { reducedMotion: 'reduce' }), shown = async () => (await p.locator('.tray .cs .no:visible').allTextContents()).sort(), says = () => p.locator('#csay').textContent();
    const drawers = await p.locator('[data-drawer]').evaluateAll((l) => l.map((a) => [a.dataset.drawer, +a.querySelector('.n').textContent]));
    ok('there is a drawer for every department, with as many courses as it says', drawers.map((d) => d[0]).sort().join() === kinds.join() && drawers.every(([k, n]) => n === all.filter((c) => c.startsWith(k + ' ')).length), drawers);
    const start = await shown();
    ok('before one is open it shows only the few that most minors share', start.length > 0 && start.length < 30 && start.every((c) => minors.filter((m) => [...m.core, ...m.electives].flatMap(has).includes(c)).length > 2), start);
    await p.locator('[data-drawer="CS"]').click(); const cs = all.filter((c) => c.startsWith('CS ')), off = cs.filter((c) => !runs(c)), first = await shown(), on = await p.evaluate(() => document.activeElement.id); await p.locator('#CS details summary').click(); const both = await shown();
    ok('opening one shows its courses, with the ones not running folded away', first.join() === cs.filter(runs).sort().join() && both.join() === [...cs].sort().join() && off.length > 0 && new URL(p.url()).hash === '#CS' && on === 'CS-h', [first, both, on]);
    await p.locator('[data-drawer="PHY"]').click(); await p.goBack();
    ok('and Back goes to the drawer before', (await shown())[0]?.startsWith('CS ') && await p.locator('[data-drawer][aria-current]').getAttribute('data-drawer') === 'CS', await shown());
    const counts = [];
    for (const sem of [1, 2]) { await p.getByLabel('Runs in').selectOption(`${sem}`); counts.push([await p.locator('[data-drawer] .n').evaluateAll((l) => l.reduce((n, x) => n + +x.textContent, 0)), newest(sem).length, await says(), (await shown()).length]); }
    ok('a semester cuts every drawer down, and too many to read stay in them', counts.every(([a, b, s, n]) => a === b && a > 45 && s.startsWith(`${a} courses in `) && n === 0), counts);
    await p.getByLabel('Runs in').selectOption(''); await p.getByLabel('Minor', { exact: true }).selectOption('film-and-media');
    const film = [...new Set(minors.find((m) => m.id === 'film-and-media').core.concat(minors.find((m) => m.id === 'film-and-media').electives).flatMap(has))].sort();
    ok('a minor shows its own courses at once, and the link says which', (await shown()).join() === film.join() && new URL(p.url()).hash === '#film-and-media', [await shown(), film]);
    await p.getByLabel('Minor', { exact: true }).selectOption(''); await p.locator('#cq').fill('csf320'); const one = await shown(); await p.locator('#cq').fill('nothing like it'); const nothing = await says();
    ok('it can be searched by code, and says so when nothing matches', one.join() === 'CS F320' && /^Nothing matches/.test(nothing), [one, nothing]);
    const q = await open('/courses/#ECON', { javaScriptEnabled: false });
    ok('without JavaScript a drawer is a link that opens it', (await q.locator('.tray:visible').evaluateAll((l) => l.map((x) => x.id))).join() === 'ECON');
    ok('no script errors in the cabinet', !p.errors.length, p.errors);
  },
  /** Each planning tool, used the way a student would use it. */
  async tools() {
    let p = await open('/plan/match/');
    const ask = () => p.locator('#mm-h').innerText(), press = (n) => p.locator('.mm-o button').nth(n - 1).click(), next = () => p.getByRole('button', { name: 'Next' }).click();
    await p.waitForSelector('.mm-ask'); const q1 = await ask();
    await press(1); await press(2); await press(3); const full = await p.locator('.mm-o button:disabled').count(), of = await p.locator('.mm-o button').count(); await press(2); await press(3); await next();
    await press(1); await next(); const early = await p.getByRole('button', { name: 'See my three' }).count(); await press(1); const q4 = await ask(), soon = await p.getByRole('button', { name: 'See my three' }).count();
    ok('the matchmaker asks one thing at a time, takes three answers at most, and offers a result once it has enough', q1 !== q4 && await p.locator('.mm-at').innerText() === '4 of 8' && full === of - 3 && early === 0 && soon === 1, [q1, q4, full, of, early, soon]);
    for (let i = 4; i <= 8; i++) await press(1);
    const best = () => p.locator('.mm-top a').evaluateAll((a) => a.map((x) => x.getAttribute('href').split('/')[2])), top = await best();
    const three = await p.getByRole('link', { name: 'Compare these three' }).getAttribute('href'), others = await p.locator('.mm-rest li').count();
    ok('it names three minors and ranks the rest', new Set(top).size === 3 && others === minors.length - 3 && three === `/plan/compare/#${top.join('--')}`, [top, others, three]);
    await p.reload(); await p.waitForSelector('.mm-top');
    await line(p, 'Your answers').locator('summary').click(); await line(p, 'Your answers').getByRole('button').first().click();
    const back = [await ask(), await p.locator('.mm-o [aria-pressed="true"]').count()];
    ok('it remembers them, and any answer can be changed', back[0] === q1 && back[1] === 1, back);
    await p.getByRole('button', { name: 'See my three' }).click(); await p.getByRole('button', { name: 'Start again' }).click();
    ok('and forgets them when asked', await ask() === q1 && await p.locator('.mm-o [aria-pressed="true"]').count() === 0 && await p.locator('.mm-top').count() === 0);

    await p.goto(SITE + three); await p.waitForSelector('.cmp-t');
    const heads = () => p.locator('.cmp-t thead th').allTextContents().then((t) => t.slice(1));
    const names = await heads(); await p.getByLabel('Third minor').selectOption(''); const two = await heads();
    ok('two or three minors can be compared, and the link follows', names.length === 3 && two.join() === names.slice(0, 2).join() && await p.evaluate(() => location.hash) === `#${top.slice(0, 2).join('--')}`, [names, two]);
    const table = p.locator('.cmp-all tbody tr'); await line(p, `All ${minors.length} in one table`).locator('summary').click(); const every = await table.count();
    await p.getByLabel('Only those that can be finished now').check(); const can = await table.count(); await p.getByLabel('Subject').selectOption('Humanities'); const few = await table.count();
    ok('and all of them seen in one table, cut down as you like', every === minors.length && can > 0 && can < every && few > 0 && few < can && !await p.locator('.cmp-all tbody .warn').count(), [every, can, few]);

    p = await open('/plan/fit/#data-science'); await p.waitForSelector('.fr-list', { state: 'attached' });
    const outs = 'section[aria-labelledby="fit-out-h"]', adds = (name) => answer(p, name);
    const sets = Object.fromEntries(await p.locator(`${outs} .ln`).evaluateAll((l) => l.map((x) => [x.querySelector('h3').textContent, [...x.querySelectorAll('.fr-list li')].map((li) => [li.querySelector('code').textContent, /Not running/.test(li.textContent)])])));
    const bad = minors.filter((m) => {
      const set = sets[m.name], live = m.electives.filter((s) => has(s).some(runs)), extra = m.electives.flatMap(has).filter((c) => !runs(c));
      return !set || set.length < m.requirement.courses || set.some(([c, off]) => off === runs(c)) || (live.length > Math.max(2, m.requirement.courses - m.core.length) && set.some(([c]) => extra.includes(c)));
    });
    ok('the eligibility checker marks what is not running, and suggests electives that are', !bad.length && Object.values(sets).flat().some((c) => c[1]), bad.map((m) => [m.name, sets[m.name]]));
    const kinds = await p.locator(outs).evaluate((s) => { const off = (l) => [...l].map((x) => /Not running/.test(x.querySelector('.fr-list').textContent)), later = [...s.querySelectorAll('details:not(.ln)')].find((d) => /can't be finished/.test(d.querySelector('summary').textContent)); return [off([...s.querySelectorAll('.ln')].filter((x) => !later.contains(x))), off(later.querySelectorAll('.ln'))]; });
    ok('and keeps the minors that need one of those apart', kinds[0].length > 0 && kinds[1].length > 0 && kinds[0].every((x) => !x) && kinds[1].every(Boolean), kinds);
    const was = await adds('Data Science'); await p.locator('#fit-q').fill('csf320'); await p.locator('.fit-list').first().getByLabel(/CS F320/).check();
    const now = await adds('Data Science'); await p.getByLabel('One of my degrees is Computer Science').check(); const shut = p.locator(`${outs} details:not(.ln)`, { hasText: 'not open to you' }); await shut.locator('summary').first().click(); const cs = await adds('Computing and Intelligence');
    await p.reload(); await p.waitForSelector('.fr-list', { state: 'attached' });
    ok('it counts what your degree already covers, and remembers it', /^\d courses, \d+ units$/.test(was) && parseInt(now) === parseInt(was) - 1 && cs === 'Not for Computer Science' && await adds('Data Science') === now && await p.locator(`${outs} .ln[open]`).count() === 1, [was, now, cs]);

    await p.goto(SITE + '/plan/track/#finance'); await p.waitForSelector('.tr');
    const core = line(p, 'Core courses'), code = await core.locator('code').first().innerText(), sums = () => text(p, '.tr dl');
    await core.getByRole('checkbox').first().check(); await p.getByLabel(`Grade in ${code}`).selectOption('B');
    ok('the tracker counts what is done', /^1 of 2/.test(await answer(p, 'Core courses')) && /Units\s+3 of 15/.test(await sums()) && /GPA, 4.5 or more\s+8\.00/.test(await sums()) && await p.locator('.tr dl .done').count() === 1, [await answer(p, 'Core courses'), await sums()]);
    await line(p, 'On your CV').locator('summary').click(); const cv = () => text(p, '.tr-cv'), bare = await cv(); await p.getByLabel('Year you graduate').fill('2028');
    ok('its CV line never claims a minor that is not finished', /BITS Pilani \(expected\)/.test(bare) && /BITS Pilani \(expected 2028\)/.test(await cv()), [bare, await cv()]);
    await p.goto(SITE + '/tools/gpa/'); await p.waitForSelector('#gp-m'); const out = () => p.locator('.gp-out').innerText();
    ok('and the GPA tool picks the grades up', await p.locator('#gp-m').inputValue() === 'finance' && /^8\.00\s*over 3 units\.\s+Meets the 4\.5 minimum/.test(await out()), await out());
    await p.locator('#gp-m').selectOption('physics');
    const [a, b] = await p.locator('.gp-any select').evaluateAll((l) => l.slice(0, 2).map((x) => x.getAttribute('aria-label')));
    await p.getByLabel(a, { exact: true }).selectOption('B'); await p.getByLabel(b, { exact: true }).selectOption('A');
    ok('two courses that fill the same place count once, with the better grade', /^10\.00\s*over 3 units/.test(await out()), [a, b, await out()]);
    await line(p, 'This semester and your CGPA').locator('summary').click();
    for (const [i, u, g] of [[1, 3, 'A'], [2, 4, 'B']]) { await p.getByLabel(`Course ${i} units`).fill(`${u}`); await p.getByLabel(`Course ${i} grade`).selectOption(g); }
    await p.getByLabel('CGPA so far').fill('7.5'); await p.getByLabel('Units so far').fill('40'); const sums2 = await text(p, '.gp-two');
    ok('and works out a new CGPA', /This semester\s+8\.86\s+New CGPA\s+7\.70/.test(sums2) && await answer(p, 'This semester and your CGPA') === '7.70', sums2); // 62/7, and (62 + 300)/47
    ok('no script errors in the tools', !p.errors.length, p.errors);
  },
  /** The site used to be somewhere else, and browsers keep what's saved for one address only. The two real addresses, played by this machine. */
  async moved() {
    const elsewhere = 'https://elsewhere.example', steal = (to, k) => `<a href="${to}/rules/#~mm~${encodeURIComponent(JSON.stringify({ [k]: '["planted"]' }))}">${to}</a>`;
    const setup = (c) => c.route(/^https:/, async (r) => {
      const u = new URL(r.request().url());
      if (u.origin === elsewhere) return r.fulfill({ contentType: 'text/html', headers: { 'referrer-policy': 'unsafe-url' }, body: steal(HOME, 'mm:track') + steal(OLD_HOME, 'mm:recent') });
      const a = await fetch(SITE + u.pathname + u.search), h = Object.fromEntries(a.headers); delete h['content-encoding']; delete h['content-length'];
      await r.fulfill({ status: a.status, headers: h, body: Buffer.from(await a.arrayBuffer()) });
    });
    const p = await open('/robots.txt', { setup, serviceWorkers: 'block' }), kept = () => p.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('mm:'))));
    const arrive = async (u) => { await p.goto(OLD_HOME + u).catch((e) => { if (!/interrupted|ERR_ABORTED/.test(e.message)) throw e; }); await p.waitForURL(HOME + '/**'); await p.waitForLoadState(); };
    await p.goto(OLD_HOME + '/robots.txt'); await p.evaluate((had) => { for (const [k, v] of Object.entries(had)) localStorage.setItem(k, v); localStorage.setItem('other', 'not ours'); }, OLDER.kept);
    const { hash, plan } = OLDER.links[0]; await arrive('/plan/roadmap/' + hash); await p.waitForSelector('.rm-card'); const got = await kept();
    ok('the old address sends you to the same page at the new one, with everything you had saved', p.url().startsWith(`${HOME}/plan/roadmap/#data-science--`) && (await planIn(p)).join() === plan.join() && Object.entries(OLDER.kept).every(([k, v]) => k.startsWith('mm:plan') || got[k] === v) && await p.evaluate(() => localStorage.getItem('other')) === null, [p.url(), await planIn(p), got]);
    await p.goto(HOME + '/plan/track/#finance'); await p.waitForSelector('.tr'); const grade = await p.getByLabel('Grade in ECON F212').inputValue();
    await p.goto(HOME + '/plan/match/'); await p.waitForSelector('.mm-top'); await p.goto(HOME + '/courses/cs-f320/'); const links = await p.locator('.ml-list a').allTextContents(), dark = await p.evaluate(() => document.documentElement.dataset.theme);
    ok('and each tool here reads it', grade === 'B' && links.join() === 'Midsem notes' && dark === 'dark', [grade, links, dark]);
    await p.evaluate(() => localStorage.setItem('mm:theme', 'light')); await arrive('/rules/?a=1#fee');
    ok('what you have here already is never written over', p.url() === HOME + '/rules/?a=1#fee' && (await kept())['mm:theme'] === 'light', [p.url(), (await kept())['mm:theme']]);
    const planted = [];
    for (const to of [HOME, OLD_HOME]) {
      for (const h of [HOME, OLD_HOME]) { await p.goto(h + '/robots.txt'); await p.evaluate(() => localStorage.clear()); }
      await p.goto(elsewhere + '/'); await p.getByRole('link', { name: to }).click(); await p.waitForURL(HOME + '/rules/**'); await p.waitForLoadState(); planted.push(...Object.entries(await kept()).filter(([, v]) => /planted/.test(v)));
      ok(`a link on another site can't plant anything here (${new URL(to).host})`, !planted.length && !/~mm~/.test(p.url()), [planted, p.url()]);
    }
    await p.goto(HOME + '/about/'); await p.evaluate((u) => { location.href = u; }, OLD_HOME + '/rules/#fee'); await p.waitForURL(HOME + '/rules/#fee'); await p.waitForLoadState(); await p.goBack(); await p.waitForLoadState();
    ok('Back goes to the page before, not round in a circle', p.url() === HOME + '/about/', p.url());
    ok('no script errors on the way', !p.errors.length, p.errors);
  },
  /** Search, light and dark, a visitor's own links, and paper. */
  async extras() {
    const p = await open('/courses/cs-f320/');
    await p.keyboard.press('Control+k'); await p.locator('#pal-q').fill('macine lerning'); await p.locator('#pal-list a').first().waitFor();
    const found = await p.locator('#pal-list a').first().innerText(); await p.keyboard.press('Enter'); await p.waitForURL((u) => u.pathname !== '/courses/cs-f320/');
    ok('search forgives typos and opens with the keyboard', /Machine Learning/.test(found), [found, p.url()]);
    await p.goto(SITE + '/courses/cs-f320/');
    const ground = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor), light = await ground();
    await p.locator('#theme').click(); await p.waitForTimeout(600); const dark = await ground(); await p.reload();
    ok('dark mode can be switched on, and stays on', light !== dark && await ground() === dark, [light, dark]);
    await line(p, 'Your own links').locator('summary').click();
    await p.getByLabel('Link', { exact: true }).fill('https://example.com/notes'); await p.getByLabel('Label', { exact: true }).fill('Midsem notes'); await p.getByRole('button', { name: 'Save on this device' }).click();
    await p.reload(); const kept = p.locator('.ml-list a'), saved = [await kept.count(), await kept.first().getAttribute('href'), await kept.first().textContent(), await kept.first().isVisible()];
    await p.locator('.ml-list button').first().click();
    ok("a visitor's own links stay on the device, in sight, until they are removed", saved.join() === '1,https://example.com/notes,Midsem notes,true' && await kept.count() === 0, saved);
    ok('no script errors', !p.errors.length, p.errors);
    const folds = [];
    for (const [u, id] of [['/rules/#letters', 'letters'], ['/rules/#open-electives', 'electives'], ['/rules/#lpu', 'lpu'], ['/courses/cs-f320/#grades', 'grades']]) { const q = await open(u, { viewport: { width: 1280, height: 600 } }); await quiet(q); const at = await q.locator(`[id="${id}"]`).boundingBox(); if (!at || at.y < 60 || at.y > 400) folds.push([u, at]); await q.close(); }
    ok('a link to one line opens what it is folded in, and stops below the header', !folds.length, folds);
    const spills = [];
    for (const u of ['/', '/minors/data-science/', '/courses/', '/courses/cs-f320/', '/rules/']) {
      const q = await open(u, { viewport: { width: 688, height: 1000 } }); await q.emulateMedia({ media: 'print' }); // A4, less its margins
      spills.push(...(await q.evaluate(() => [...document.querySelectorAll('main, main :is(td, th, dd, a)')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.trim().slice(0, 40)))).map((t) => `${u} ${t}`));
      if (await q.locator('main :is(button:not(.term), input, select):visible').count()) spills.push(`${u} prints something to press`);
      const shut = await q.locator('.toc:not(.quiet) .ln-b').evaluateAll((l) => l.filter((x) => !x.closest('.noprint') && !x.getBoundingClientRect().height).length); if (shut) spills.push(`${u} leaves ${shut} lines folded`);
    }
    ok('on paper every line is open, nothing spills out of its column, and nothing to press is printed', !spills.length, spills.slice(0, 8));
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
    const rows = await p.locator('.pq-t tbody tr').evaluateAll((l) => l.map((x) => [x.children[0].textContent, x.children[1].textContent])), terms = rows.map((r) => r[0]);
    ok('PDFs, scans and photos are read on the device', v.every((x) => /gradient descent/i.test(x)) && rows.some((r) => r.join() === 'gradient descent,3 of 3') && !terms.some((t) => /birla|semester/.test(t)) && !p.errors.length && !outside.length, { v: v.map((x) => x.slice(0, 80)), rows, errors: p.errors, outside });
  },
  async phone() {
    const TOUCH = { ...PHONE, isMobile: true, hasTouch: true }, wide = (p) => p.evaluate(() => Math.max(innerWidth, document.documentElement.scrollWidth)); // a phone counts a page that is too wide as a wider window
    let p = await open('/plan/compare/#data-science--finance--aeronautics', TOUCH);
    await p.waitForSelector('.cmp-t');
    ok('three minors fit side by side on a phone', await wide(p) === 360 && await p.locator('.cmp-t').evaluate((t) => t.scrollWidth <= t.clientWidth), await wide(p));

    p = await open('/', TOUCH);
    const flat = await p.locator('.book:not(.out) .pull').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    ok('on a phone the books lie in a pile, each with room for a finger', flat.length === minors.length - 1 && flat.every(([w, h]) => w > 250 && h >= 40) && await wide(p) === 360, flat);
    const id = (await p.locator('.book:not(.out)').nth(9).getAttribute('id')), book = p.locator(`#${id}`); await book.scrollIntoViewIfNeeded(); const y = (await book.boundingBox()).y;
    await book.locator('.pull').tap(); await p.locator(`#${id}.out .card .btn`).waitFor(); const after = (await book.boundingBox()).y;
    ok('a tap opens one where it lies, and the pile doesn’t jump', Math.abs(after - y) <= 2 && await p.locator('.book.out').count() === 1 && p.url() === SITE + '/', [y, after]);
    await book.locator('.btn').tap(); await p.waitForURL(`${SITE}/minors/${id.slice(2)}/`);

    p = await open('/courses/', TOUCH); await p.locator('[data-drawer="ECON"]').tap(); await still(p);
    const top = (await p.locator('#ECON').boundingBox()).y; await p.locator('#ECON .up').tap(); await still(p); const cab = (await p.locator('#cab').boundingBox()).y;
    ok('a drawer opens at its courses, and there is a way back up to the drawers', top >= 0 && top < 200 && cab > -20 && cab < 200, [top, cab]);

    p = await open('/plan/roadmap/#data-science', TOUCH); await p.waitForSelector('.rm-card');
    const card = p.locator('.rm-col .rm-card').first(), code = await card.getAttribute('data-card'), col = (id) => p.locator(`.rm-col[data-sem="${id}"]`);
    await card.tap(); await col('3-1').locator('.rm-drop').tap();
    ok('in the planner a tap picks a course up and another puts it down', await col('3-1').locator(`[data-card="${code}"]`).count() === 1 && await p.locator(`[data-card="${code}"]`).count() === 1, code);
    p = await open('/plan/fit/', TOUCH); await p.waitForSelector('.fr-list', { state: 'attached' });
    await p.locator('section[aria-labelledby="fit-out-h"] .ln summary').first().tap();
    ok('and the eligibility checker keeps to the screen', await wide(p) === 360, await wide(p));
  },
  async offline() {
    const p = await open('/');
    await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await p.waitForTimeout(500); await p.reload();
    const file = path.join(dist, 'client/search.json'), old = readFileSync(file, 'utf8');
    const count = () => p.evaluate(async () => (await (await fetch('/search.json')).json()).length);
    const a = await count(); writeFileSync(file, '[]'); let z; try { z = await count(); } finally { writeFileSync(file, old); }
    ok('the search list updates for returning visitors', a > 200 && z === 0, [a, z]);
    await p.goto(SITE + '/rules/'); await p.waitForTimeout(200);
    await p.context().setOffline(true);
    await p.goto(SITE + '/rules/'); const seen = await text(p, 'h1');
    await p.goto(SITE + '/about/').catch(() => {}); const unseen = await text(p, 'h1');
    ok('visited pages open offline, others explain why not', seen === 'The rules for every minor' && /offline/.test(unseen), [seen, unseen]);
  },
};
// Every kind of page, with every line of it open: no accessibility problems, no script errors, nothing wider than the screen.
const pages = ['/', '/minors/data-science/', '/minors/water-and-sanitation/', '/minors/biomedical-engineering/', '/minors/physics/', '/courses/', '/courses/#BITS', '/courses/cs-f320/', '/courses/an-f311/', '/courses/cs-f213/', '/courses/phy-f312/', '/courses/ece-f212/', '/papers/', '/papers/#finance', '/plan/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/plan/track/', '/tools/gpa/', '/tools/pyq/', '/rules/', '/about/', '/privacy/', '/nope/'];
const unfold = (p) => p.evaluate(() => { for (const d of document.querySelectorAll('main details')) d.open = true; });
for (const [name, opts] of [['desktop', DESK], ['phone', PHONE], ['dark', { ...DESK, colorScheme: 'dark' }]]) for (let i = 0; i < 3; i++) checks[`pages-${name}-${i + 1}`] = async () => {
  const bad = [], mine = pages.filter((_, k) => k % 3 === i);
  for (const u of mine) {
    const p = await open(u, { ...opts, reducedMotion: 'reduce' });
    await quiet(p); const over = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth), shut = await over();
    await unfold(p); await p.waitForTimeout(150);
    const { violations } = await new Axe({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    const wide = Math.max(shut, await over());
    if (violations.length || p.errors.length || wide > 0) bad.push({ u, axe: violations.map((v) => `${v.id} ×${v.nodes.length} ${v.nodes[0].html.slice(0, 110)}`), errors: p.errors, wide });
    await p.context().close();
  }
  ok(`${mine.length} pages are clean (${name})`, !bad.length, bad);
};
// Between and beyond those two sizes: a small phone, a tablet, small laptops, a large screen.
checks.widths = async () => {
  // Some screens round every letter up to whole pixels, which makes small text a few percent wider. What fits there fits anywhere.
  const bad = [], out = new Set(), rounded = await chromium.launch({ args: ['--font-render-hinting=full'] });
  /** Boxes that something runs out of. A shelf and the cabinet reach the window's edges on purpose, an open drawer or a chosen book stands out, and a book is a solid thing seen from an angle. */
  const spills = (p) => p.evaluate(() => {
    const over = (e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).overflowX === 'visible' && !e.closest('.sr-only, svg, .bay, .mm-shelf');
    return [...document.querySelectorAll('main *:not(.files, .mm, .gp, .tr, .bays, .shelf, .cab ul, .cab li, .case ul, .case li)')].filter((e) => over(e) && ![...e.children].some(over)).map((e) => `${e.tagName} ${e.textContent.trim().slice(0, 40)}`);
  });
  await Promise.all([0, 1].map(async (half) => {
    for (const u of pages.filter((_, i) => i % 2 === half)) {
      const p = await open(u, { on: rounded }); await quiet(p); await unfold(p);
      for (const width of [320, 700, 768, 861, 1024, 1181, 1920]) {
        await p.setViewportSize({ width, height: 900 });
        for (const x of await spills(p)) out.add(`${u} at ${width}: ${x}`);
        const wide = await p.evaluate(() => document.documentElement.scrollWidth); if (wide <= width) continue;
        bad.push([u, width, wide, await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.tagName}.${e.className}`).slice(0, 4))]);
      }
      await p.context().close();
    }
  }));
  ok('no page is wider than its window, from a small phone to a large screen', !bad.length, bad);
  const shelf = await open('/', { on: rounded }); await quiet(shelf);
  for (const width of [861, 960, 1180, 1385, 1920]) {
    await shelf.setViewportSize({ width, height: 800 });
    for (const x of await shelf.evaluate(() => [...document.querySelectorAll('.spine b')].filter((e) => { const r = document.createRange(), s = e.closest('.spine').getBoundingClientRect(); r.selectNodeContents(e); return s.height && r.getBoundingClientRect().bottom > s.bottom - 16; }).map((e) => e.textContent))) out.add(`the spine of ${x} at ${width}`);
  }
  ok('and nothing runs out of its box', !out.size, [...out].slice(0, 8));
  await rounded.close();
  const p = await open('/courses/#HSS', { viewport: { width: 1280, height: 600 }, reducedMotion: 'reduce' }), under = [];
  await unfold(p); await p.locator('#HSS .cs a').last().focus();
  for (let i = 0; i < 30; i++) { await p.keyboard.press('Shift+Tab'); const at = await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(), top = document.elementFromPoint(r.left + 5, r.top + 3); return [document.activeElement.textContent, document.activeElement.contains(top)]; }); if (!at[1]) under.push(at[0]); }
  ok('tabbing back up a list never hides a link under the header', !under.length, under);
};
// Nothing the reader can see moves while a page loads on a slow line. 0.1 is the usual limit for this score; ours is 0.05.
for (const [name, opts] of [['phone', PHONE], ['desktop', DESK]]) checks[`steady-${name}`] = async () => {
  const bad = [], some = ['/', '/minors/data-science/', '/courses/', '/courses/cs-f320/', '/papers/', '/papers/#finance', '/rules/', '/plan/match/', '/plan/fit/', '/plan/compare/', '/plan/roadmap/', '/plan/track/', '/tools/gpa/'];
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
