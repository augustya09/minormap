// The built site on top of the real database functions and sign-in, running on this machine. Only Google is a stand-in.
//   npm run build:e2e && npm run test:together       (needs `npm ci` in cloudflare/ as well)
import { createRequire } from 'node:module';
import { start } from '../../cloudflare/test/server.mjs';
import { SITE, startSite } from './site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const api = await start({ site: SITE, port: 9911 });
const stopSite = await startSite();
const browser = await chromium.launch();
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(info) ?? ''); };
const BITS = '@pilani.bits-pilani.ac.in';

/** One person with their own browser. On Google's page they pick `google.email`, or press Cancel if it is empty. */
async function person(email) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = Object.assign(await c.newPage(), { google: { email }, errors: [] });
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => { if (!/^Transition was/.test(e.message)) p.errors.push(e.message); });
  // Caught before the browser follows the redirect, so nothing here ever reaches the real Google.
  await c.route('**/api/auth/google?*', async (r) => {
    const res = await r.fetch({ maxRedirects: 0 }), q = new URL(res.headers().location).searchParams, to = new URL(q.get('redirect_uri'));
    to.searchParams.set('state', q.get('state'));
    const { email: e, ...claims } = p.google;
    if (e) to.searchParams.set('code', Buffer.from(JSON.stringify({ sub: 'g-' + e, email: e, nonce: q.get('nonce'), ...claims })).toString('base64url'));
    else to.searchParams.set('error', 'access_denied');
    return r.fulfill({ contentType: 'text/html', body: `<title>Google</title><script>location.replace(${JSON.stringify(to.href)})</script>` });
  });
  return p;
}
const google = (p) => p.getByRole('button', { name: 'Continue with Google' }).click();
const chip = (p) => p.locator('[data-acct]');
const handleOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('mm:me'))?.handle);

const [asha, ben, visitor] = await Promise.all([person('f20230101' + BITS), person('f20210202' + BITS), person('')]);
try {
  // ── Signing in ──
  await asha.goto(SITE + '/community/new/?kind=question&minor=data-science');
  await google(asha);
  await asha.locator('#n-t').waitFor();
  ok('Google brings people back to the page they were on, signed in', asha.url() === SITE + '/community/new/?kind=question&minor=data-science' && /^[A-Z]\w+\d+$/.test(await chip(asha).innerText()), asha.url());
  const cookies = await asha.context().cookies();
  ok('scripts can see only half of the session', cookies.find((c) => c.name === 'mm')?.httpOnly === true && cookies.find((c) => c.name === 'mm-in')?.httpOnly === false && cookies.length === 2, cookies.map((c) => c.name));

  await visitor.goto(SITE + '/community/signin/');
  await google(visitor);
  await visitor.getByText('Google says the sign-in was cancelled').waitFor();
  visitor.google = { email: 'someone@gmail.com', hd: null };
  await google(visitor);
  await visitor.getByText('That account isn’t a BITS Pilani one').waitFor();
  ok('cancelling, and using another account, are explained', (await chip(visitor).innerText()) === 'Sign in');

  // ── A question, an answer, and hearing about it ──
  await asha.locator('#n-t').fill('Is the Data Science minor manageable from mechanical?');
  await asha.locator('#n-b').fill('I like statistics but worry about the programming load.');
  await asha.getByRole('button', { name: /^(Ask|Post)/ }).last().click();
  await asha.waitForURL('**/community/thread/?id=*');
  const thread = asha.url(), html = await (await fetch(thread)).text();
  ok('a new question has its own shareable page', /<title>Is the Data Science minor manageable/.test(html), thread);
  await ben.goto(thread);
  await ben.getByRole('button', { name: 'Sign in to answer' }).click();
  await google(ben);
  await ben.locator('#reply').fill('Yes. Practise a little Python every week.');
  await ben.getByRole('button', { name: 'Post answer' }).click();
  await ben.getByText('Practise a little Python').first().waitFor();
  await ben.locator('article.post').getByRole('button', { name: /helpful/i }).click();
  await ben.waitForTimeout(300);
  await asha.goto(SITE + '/community/me/');
  await asha.locator('.nt li').first().waitFor();
  ok('the asker is told about the answer', (await asha.locator('.nt li').count()) === 1 && /manageable from mechanical/.test(await asha.locator('.nt').first().innerText()));
  await asha.goto(thread);
  await asha.locator('.act.accept').click();
  await asha.getByRole('button', { name: 'Unmark' }).waitFor();
  const bens = await handleOf(ben);
  await visitor.goto(SITE + '/community/leaderboard/');
  await visitor.getByText(bens).first().waitFor();
  ok('answering earns points everyone can see', /12/.test(await visitor.locator('main').innerText()));

  // ── Search and ratings ──
  await visitor.goto(SITE + '/community/?q=mechanics');
  await visitor.locator('.pc').first().waitFor();
  ok('search finds the question by another form of a word', /manageable from mechanical/.test(await visitor.locator('.pc').first().innerText()));
  const saved = await ben.evaluate((a) => fetch('/api/rpc/save_review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).then((r) => r.json()),
    { p_kind: 'course', p_target: 'CS F320', p_term: '2024-25 Sem 1', p_difficulty: 4, p_workload: 4, p_grading: null, p_usefulness: 5, p_recommend: true, p_body: 'The project was the best part.', p_anonymous: true });
  await visitor.goto(SITE + '/courses/cs-f320/');
  await visitor.locator('#community').scrollIntoViewIfNeeded();
  await visitor.getByText('The project was the best part.').waitFor();
  ok('a rating shows on the course page without a name', saved > 0 && !(await visitor.locator('main').innerText()).includes(bens));

  // ── The assistant uses the same session, and gives the question back when no answer comes ──
  const ask = (p) => p.evaluate(() => fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', text: 'Hi' }] }) }).then(async (r) => [r.status, await r.text()]));
  const [a, b] = [await ask(visitor), await ask(ben)];
  ok('the assistant knows who is asking', a[0] === 401 && b[0] === 200 && JSON.parse(b[1].trim().split('\n').pop()).left === 20, [a, b]);

  // ── Moderating ──
  await api.sql("update profiles set role = 'admin' where handle = ?", await handleOf(asha));
  await visitor.goto(SITE + '/minors/data-science/');
  await visitor.getByRole('button', { name: 'Report something wrong' }).click();
  await visitor.locator('dialog[open] textarea').fill('One course name looks wrong.');
  await visitor.locator('dialog[open]').getByRole('button', { name: 'Send' }).click();
  await visitor.getByText('Sent. Thank you.').waitFor();
  await asha.goto(SITE + '/community/mod/');
  await asha.getByText('One course name looks wrong.').waitFor();
  ok('a problem report reaches the moderators', (await asha.locator('main').innerText()).includes('/minors/data-science/'));

  // ── Leaving ──
  await ben.goto(SITE + '/community/me/');
  const old = await ben.context().cookies();
  const tab = await ben.context().newPage(); await tab.goto(SITE + '/community/');
  await tab.locator('[data-acct].in').waitFor();
  await ben.getByRole('button', { name: /Sign out/ }).click();
  await ben.waitForURL('**/community/');
  await tab.locator('[data-acct]:not(.in)').waitFor();
  await ben.context().addCookies(old);
  await ben.goto(SITE + '/community/me/');
  await ben.getByRole('button', { name: 'Continue with Google' }).waitFor();
  ok('signing out ends it in every tab, and old cookies are useless', (await ben.context().cookies()).length === 0);
  await asha.goto(SITE + '/community/me/');
  const mine = await handleOf(asha);
  await asha.locator('#del-c').fill(mine);
  await asha.getByRole('button', { name: 'Delete my account' }).click();
  await asha.getByRole('button', { name: 'Delete everything now' }).click();
  await asha.waitForURL((u) => !u.pathname.includes('/me/'));
  await visitor.goto(thread);
  await visitor.getByText('Deleted question').first().waitFor();
  ok('deleting an account leaves only other people’s answers', (await visitor.getByText('Practise a little Python').count()) > 0 && !(await visitor.locator('main').innerText()).includes(mine));
  const health = await (await fetch(SITE + '/api/health')).json();
  ok('health check', health.ok && health.courses === 227 && health.minors === 16, health);
  const errors = [...asha.errors, ...ben.errors, ...visitor.errors];
  ok('no script errors', !errors.length, errors);
} catch (e) { ok('the flow finished', false, [e.message.slice(0, 500), asha.url(), ben.url(), visitor.url()]); }
await browser.close(); stopSite(); await api.stop();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
