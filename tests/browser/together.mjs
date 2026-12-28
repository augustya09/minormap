// The built site on top of the real database functions, running on this machine.
//   npm run build:e2e && npm run test:together       (needs `npm ci` in cloudflare/ as well)
import { createRequire } from 'node:module';
import { start } from '../../cloudflare/test/server.mjs';
import { SITE, startSite } from './site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const api = await start({ site: SITE, google: false, port: 9911 });
const stopSite = await startSite();
const browser = await chromium.launch();
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(info) ?? ''); };

try {
  const p = await browser.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(SITE + '/minors/data-science/');
  await p.getByRole('button', { name: 'Report something wrong' }).click();
  const box = p.locator('dialog[open]'), send = (text) => box.locator('textarea').fill(text).then(() => box.getByRole('button', { name: 'Send' }).click());
  await send('One course name looks wrong.');
  await p.getByText('Sent. Thank you.').waitFor();
  const kept = await api.sql('select kind, page, message, user_id from feedback');
  ok('a problem report is kept, with the page and without the sender', JSON.stringify(kept) === JSON.stringify([{ kind: 'problem', page: '/minors/data-science/', message: 'One course name looks wrong.', user_id: null }]), kept);
  await api.sql("update totals set n = 60 where bucket = 'feedback'");
  await send('Another thing looks wrong.');
  await p.getByText('The inbox is full for today.').waitFor();
  ok('when the inbox is full they are told, and keep their words', (await box.locator('textarea').inputValue()) === 'Another thing looks wrong.' && (await api.sql('select id from feedback')).length === 1);

  ok('no script errors', !errors.length, errors);
  await p.evaluate(() => { setTimeout(() => { throw new Error('a made-up mistake'); }); });
  let counted = []; for (let i = 0; i < 40 && !counted.length; i++) { await p.waitForTimeout(50); counted = await api.sql('select message, page, n from errors'); }
  ok('a script error is counted, with its page', counted.length === 1 && /a made-up mistake/.test(counted[0].message) && counted[0].page === '/minors/data-science/', counted);

  const health = await (await fetch(SITE + '/api/health')).json();
  // The database still has the lists of an older version. No page uses them: they only show that it answers.
  ok('health check', health.ok && health.courses === 227 && health.minors === 16, health);
} catch (e) { ok('the flow finished', false, e.message.slice(0, 500)); }
await browser.close(); stopSite(); await api.stop();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
