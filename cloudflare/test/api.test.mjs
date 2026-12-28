import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './server.mjs';

const BITS = '@pilani.bits-pilani.ac.in';
let s, rpc, sql;
before(async () => { s = await start(); ({ rpc, sql } = s); });
after(() => s.stop());

const refuses = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });
let count = 0;
/** A signed-in student. */
async function student(id = `f2022${String(++count).padStart(4, '0')}`) {
  const { cookies } = await s.signIn(id + BITS);
  const me = await rpc(cookies, 'me');
  return Object.assign(cookies, { toString: () => me.handle, [Symbol.for('me')]: me });
}
const who = (u) => u[Symbol.for('me')];
const old = (...us) => Promise.all(us.map((u) => sql("update profiles set created_at = '2025-01-01T00:00:00.000Z' where id = ?", who(u).id)));
const role = (u, r) => sql('update profiles set role = ? where id = ?', r, who(u).id);
const ask = (u, o = {}) => rpc(u, 'create_post', { p_kind: 'question', p_title: 'Is the Data Science minor heavy on maths?', p_body: 'Thinking of taking machine learning next sem.', ...o });
const reply = (u, post, body = 'Yes, it needs solid probability.', o = {}) => rpc(u, 'create_reply', { p_post: post, p_body: body, ...o });
const listed = async (u, a = {}) => (await rpc(u, 'list_posts', { p_limit: 50, ...a })).items;
const find = async (id, u, a) => (await listed(u, a)).find((p) => p.id === id);

// ── Signing in ───────────────────────────────────────────────────────────────────────────────
test('sign-in sends people to Google safely', async () => {
  const { google, cookies, at, set } = await s.signIn('f20220900' + BITS, { next: '/community/thread/?id=4#r2' });
  const q = google.searchParams;
  assert.equal(google.origin + google.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(q.get('redirect_uri'), 'https://minorpilani.test/api/auth/callback');
  assert.equal(q.get('scope'), 'openid email', 'asks for nothing beyond the address');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(at, 'https://minorpilani.test/community/thread/?id=4#r2', 'and brings them back to the page they were on');
  assert.deepEqual(Object.keys(cookies).sort(), ['__Host-mm', 'mm-in']);
  assert.match(set.find((c) => c.startsWith('__Host-mm=')), /HttpOnly/);
  assert.ok(set.every((c) => /Secure/.test(c) && /SameSite=Lax/.test(c)));
  assert.equal((await rpc(cookies, 'me')).email, 'f20220900' + BITS);
});
test('only BITS accounts get in', async () => {
  const before = (await sql('select count(*) n from users'))[0].n;
  const no = async (email, claims) => { const r = await s.signIn(email, claims); assert.match(r.at, /signin\/\?error=domain/); assert.ok(!r.cookies['mm-in']); };
  await no('someone@gmail.com', { hd: null });
  await no('f20220001@goa.bits-pilani.ac.in');
  await no('f20220001' + BITS, { email_verified: false });
  await no('f20220001' + BITS, { hd: null }); // a private Google account opened with a college address
  await no('f20220001' + BITS + '.evil.com');
  assert.equal((await sql('select count(*) n from users'))[0].n, before);
});
test('a tampered or repeated sign-in is refused', async () => {
  assert.match((await s.signIn('f20220002' + BITS, { state: 'guess' })).at, /error=expired/);
  assert.match((await s.signIn('f20220002' + BITS, { nonce: 'other' })).at, /error=failed/);
  assert.match((await s.signIn('f20220002' + BITS, { aud: 'another-app' })).at, /error=failed/);
  assert.match((await s.signIn('f20220002' + BITS, { exp: 1000 })).at, /error=failed/);
  assert.match((await s.signIn('f20220002' + BITS, { code: 'used' })).at, /error=failed/);
  const a = await s.raw('/auth/google'), c = s.jar(a), state = new URL(a.headers.get('location')).searchParams.get('state');
  assert.match((await s.raw(`/auth/callback?error=access_denied&state=${state}`, { cookies: c })).headers.get('location'), /error=cancelled/);
});
test('sign-in only ever returns to this site', async () => {
  for (const next of ['https://evil.example/x', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)', '/api/auth/google']) assert.equal((await s.signIn('f20220900' + BITS, { next })).at, 'https://minorpilani.test/community/', next);
});
test('signing out ends the session on the server, and either cookie alone is useless', async () => {
  const u = await student();
  assert.equal(await rpc({ '__Host-mm': u['__Host-mm'] }, 'me'), null);
  assert.equal(await rpc({ 'mm-in': u['mm-in'] }, 'me'), null);
  const r = await s.raw('/auth/signout', { method: 'POST', cookies: u, headers: { 'content-type': 'application/json', origin: s.site }, body: '{}' });
  assert.deepEqual(s.jar(r, { ...u }).__proto__ && Object.keys(s.jar(r, { '__Host-mm': 'x', 'mm-in': 'y' })), []);
  assert.equal(await rpc(u, 'me'), null);
  await refuses(ask(u), /^MM_AUTH/);
});
test('sessions run out, and last longer for people who keep coming back', async () => {
  const u = await student();
  await sql("update sessions set seen_at = '2026-01-01T00:00:00.000Z', expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 day') where user_id = ?", who(u).id);
  const r = await s.raw('/rpc/me', { method: 'POST', cookies: u, headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.headers.getSetCookie().length, 2);
  const [{ d }] = await sql("select julianday(expires_at) - julianday('now') as d from sessions where user_id = ?", who(u).id);
  assert.ok(d > 59);
  await sql("update sessions set expires_at = '2026-01-01T00:00:00.000Z' where user_id = ?", who(u).id);
  assert.equal(await rpc(u, 'me'), null);
});
test('the database holds no usable cookies and no names or pictures', async () => {
  const u = await student();
  const [row] = await sql('select * from sessions where user_id = ?', who(u).id);
  assert.match(row.hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(row).includes(u['mm-in']));
  assert.deepEqual(Object.keys((await sql('select * from users limit 1'))[0]).sort(), ['created_at', 'email', 'fp', 'id', 'sub']);
});
test('signing in twice at once makes one account; a new Google number for the same address keeps it', async () => {
  const both = await Promise.all([1, 2, 3].map(() => s.signIn('f20220777' + BITS)));
  const ids = new Set(await Promise.all(both.map(async (b) => (await rpc(b.cookies, 'me')).id)));
  assert.equal(ids.size, 1);
  const again = await s.signIn('F20220777' + BITS, { sub: 'g-new' });
  assert.ok(ids.has((await rpc(again.cookies, 'me')).id));
});
test('batch and degree come from the address', async () => {
  const a = who(await student('f20250002')), b = who(await student('h20240003')), c = who(await student('registrar'));
  assert.match(a.handle, /^[A-Z][a-z]+[A-Z][a-z]+\d+$/);
  assert.deepEqual([a.batch, a.degree, b.batch, b.degree, c.batch, c.degree], [2025, 'f', 2024, 'h', null, null]);
});

// ── The door ─────────────────────────────────────────────────────────────────────────────────
test('other sites, odd requests and unknown functions are turned away', async () => {
  const u = await student();
  const post = (p, headers, body = '{}') => s.raw(p, { method: 'POST', cookies: u, headers, body }).then((r) => r.status);
  const J = { 'content-type': 'application/json' };
  assert.equal(await post('/rpc/me', { ...J, origin: 'https://evil.example' }), 403);
  assert.equal(await post('/rpc/me', { ...J, origin: s.oldSite }), 200, 'the address the site had before still works');
  assert.equal(await post('/rpc/me', { ...J, origin: s.oldSite + '.evil.example' }), 403);
  assert.equal(await post('/rpc/me', { 'content-type': 'text/plain' }), 415);
  assert.equal(await post('/rpc/constructor', J), 404);
  assert.equal(await post('/rpc/nope', J), 404);
  assert.equal(await post('/rpc/me', J, '[1]'), 400);
  assert.equal(await post('/rpc/me', J, '{'), 400);
  assert.equal(await post('/rpc/create_post', J, JSON.stringify({ p_body: 'x'.repeat(70000) })), 413);
  assert.equal((await s.raw('/rpc/me')).status, 404);
  const r = await s.raw('/rpc/community_info', { method: 'POST', headers: J, body: '{}' });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
test('visitors cannot write, and members cannot moderate', async () => {
  const u = await student();
  const writes = ['update_me', 'delete_me', 'create_post', 'edit_post', 'delete_post', 'create_reply', 'edit_reply', 'delete_reply', 'accept_reply', 'toggle_vote', 'save_review', 'delete_review', 'add_resource', 'delete_resource', 'report', 'my_activity', 'my_notices', 'mark_notices_seen', 'ai_take_quota', 'ai_refund', 'admin_set_role'];
  const mods = ['mod_queue', 'mod_set_hidden', 'mod_dismiss', 'mod_ban', 'mod_history', 'mod_inbox', 'mod_inbox_done', 'mod_errors'];
  for (const f of [...writes, ...mods]) await refuses(rpc(null, f), /^MM_AUTH/);
  for (const f of [...mods, 'admin_set_role']) await refuses(rpc(u, f), /^MM_FORBIDDEN/);
});
test('everything typed is checked, and nothing typed is run', async () => {
  const u = await student();
  const nasty = "x'); drop table posts; --";
  assert.ok(await ask(u, { p_title: nasty.padEnd(10), p_body: nasty }));
  assert.deepEqual((await rpc(null, 'list_posts', { p_author: nasty, p_kind: nasty, p_minor: nasty, p_sort: nasty, p_limit: nasty, p_offset: nasty })).items, []);
  for (const q of ['"', '""', '*', 'a* NEAR(b)', 'title:x', '-', '- -x', 'or or', ')(', "'", '🎓', 'NOT', 'x AND']) assert.ok(Array.isArray((await rpc(null, 'list_posts', { p_q: q, p_sort: 'relevance' })).items), q);
  await refuses(ask(u, { p_title: 'short' }), /^MM_INPUT: titles/);
  await refuses(ask(u, { p_title: 'x'.repeat(161) }), /^MM_INPUT: titles/);
  await refuses(ask(u, { p_body: '  \u0007 ' }), /^MM_INPUT: write/);
  await refuses(ask(u, { p_kind: 'advert' }), /^MM_INPUT/);
  await refuses(ask(u, { p_minor: 'astrology' }), /^MM_INPUT: unknown minor/);
  await refuses(ask(u, { p_course: 'XX F999' }), /^MM_INPUT: unknown course/);
  await refuses(ask(u, { p_url: 'http://example.com' }), /^MM_INPUT: links/);
  await refuses(ask(u, { p_url: 'javascript:alert(1)' }), /^MM_INPUT: links/);
  for (const v of ['1; drop', -1, 1.5, {}, null, 99999]) await refuses(rpc(u, 'toggle_vote', { p_kind: 'post', p_id: v }), /^MM_INPUT/);
  await refuses(rpc(u, 'toggle_vote', { p_kind: 'constructor', p_id: 1 }), /^MM_INPUT/);
  assert.equal(await rpc(null, 'get_thread', { p_id: 'abc' }), null);
});

// ── Asking and answering ─────────────────────────────────────────────────────────────────────
test('asking, answering, helpful marks and the accepted answer', async () => {
  const [a, b] = [await student(), await student()];
  const q = await ask(a, { p_minor: 'data-science', p_course: 'BITS F464' }), r = await reply(b, q);
  assert.deepEqual(await rpc(b, 'toggle_vote', { p_kind: 'post', p_id: q }), { voted: true, score: 1 });
  assert.deepEqual(await rpc(b, 'toggle_vote', { p_kind: 'post', p_id: q }), { voted: false, score: 0 });
  await rpc(b, 'toggle_vote', { p_kind: 'post', p_id: q });
  await refuses(rpc(b, 'accept_reply', { p_post: q, p_reply: r }), /^MM_FORBIDDEN/);
  await refuses(rpc(a, 'toggle_vote', { p_kind: 'post', p_id: q }), /^MM_INPUT: you cannot mark your own/);
  await rpc(a, 'accept_reply', { p_post: q, p_reply: r });
  await rpc(a, 'toggle_vote', { p_kind: 'reply', p_id: r });
  const r2 = await reply(a, q, 'Thanks!');
  const t = await rpc(null, 'get_thread', { p_id: q });
  assert.equal(t.post.accepted_reply_id, r);
  assert.deepEqual([t.post.score, t.post.reply_count, t.post.voted, t.post.mine, t.post.author.batch], [1, 2, false, false, 2022]);
  assert.deepEqual(t.replies.map((x) => [x.id, x.accepted, x.score, x.is_op]), [[r, true, 1, false], [r2, false, 0, true]]);
  assert.match(t.post.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal((await rpc(b, 'get_thread', { p_id: q })).post.voted, true);
  await refuses(rpc(b, 'edit_post', { p_id: q, p_title: 'Taking over this post', p_body: 'x' }), /^MM_FORBIDDEN/);
  await refuses(rpc(b, 'delete_post', { p_id: q }), /^MM_FORBIDDEN/);
  await refuses(rpc(a, 'edit_reply', { p_id: r, p_body: 'x' }), /^MM_FORBIDDEN/);
  await refuses(rpc(a, 'delete_reply', { p_id: r }), /^MM_FORBIDDEN/);
  await rpc(a, 'edit_post', { p_id: q, p_title: 'Is the Physics minor heavy on maths?', p_body: 'Changed my mind.' });
  assert.ok((await rpc(null, 'get_thread', { p_id: q })).post.edited_at);
});
test('anonymous posts never carry a name', async () => {
  const [a, b] = [await student(), await student()];
  const q = await ask(a, { p_kind: 'discussion', p_title: 'Honest take on the Finance workload', p_anonymous: true });
  const r = await reply(a, q, 'Adding more.', { p_anonymous: true });
  for (const u of [null, b, a]) {
    const t = await rpc(u, 'get_thread', { p_id: q });
    assert.equal(t.post.author, null); assert.equal(t.replies[0].author, null); assert.equal(t.post.mine, u === a);
    assert.ok(!JSON.stringify([t, await listed(u)]).includes(who(a).id), 'no account number either');
  }
  assert.deepEqual(await listed(null, { p_author: String(a) }), []);
  const p = await rpc(null, 'get_profile', { p_handle: String(a) });
  assert.deepEqual([p.replies, p.points], [[], 0]);
  await rpc(a, 'delete_reply', { p_id: r });
});
test('search finds words in any form, and ranks titles first', async () => {
  const a = await student();
  const one = await ask(a, { p_title: 'Zoology electives and thermodynamics', p_body: 'Nothing else here.' });
  const two = await ask(a, { p_title: 'Another question entirely, please help', p_body: 'I was studying zoologies and photonics.', p_course: 'CS F320' });
  const ids = async (q, o = {}) => (await listed(null, { p_q: q, p_sort: 'relevance', ...o })).map((p) => p.id);
  assert.deepEqual(await ids('zoology'), [one, two]);
  assert.deepEqual(await ids('is the zoology in photonics'), [two], 'small words are ignored');
  assert.deepEqual(await ids('zoology -photonics'), [one]);
  assert.deepEqual(await ids('photonics or thermodynamics').then((x) => x.sort()), [one, two].sort());
  assert.deepEqual(await ids('"studying zoologies"'), [two]);
  assert.deepEqual(await ids('CS F320 photonics'), [two]);
  await rpc(a, 'edit_post', { p_id: two, p_title: 'Another question entirely, please help', p_body: 'Never mind.' });
  assert.deepEqual(await ids('photonics'), [], 'edits are searchable at once');
  await rpc(a, 'delete_post', { p_id: one });
  assert.deepEqual(await ids('thermodynamics'), []);
  assert.equal((await sql('select count(*) n from posts_fts'))[0].n, (await sql('select count(*) n from posts'))[0].n);
});
test('sorting and paging', async () => {
  const [a, b] = [await student(), await student()];
  const ids = []; for (let i = 0; i < 4; i++) ids.push(await ask(a, { p_kind: 'story', p_title: `Story number ${i} about a minor` }));
  await rpc(b, 'toggle_vote', { p_kind: 'post', p_id: ids[1] });
  await reply(b, ids[0]);
  const get = async (o) => (await listed(null, { p_kind: 'story', ...o })).map((p) => p.id);
  assert.equal((await get({ p_sort: 'top' }))[0], ids[1]);
  assert.equal((await get({ p_sort: 'active' }))[0], ids[0]);
  assert.deepEqual(await get({ p_sort: 'new' }), [...ids].reverse());
  assert.deepEqual([...(await get({ p_sort: 'new', p_limit: 2 })), ...(await get({ p_sort: 'new', p_limit: 2, p_offset: 2 }))], [...ids].reverse());
  assert.equal((await rpc(null, 'list_posts', { p_kind: 'story', p_limit: 1 })).total, 4);
});
test('your own replies do not make a question answered; hidden ones do not either', async () => {
  const [a, b, m] = [await student(), await student(), await student()]; await role(m, 'mod');
  const q = await ask(a);
  for (let i = 0; i < 3; i++) await reply(a, q, 'Replying to myself ' + i);
  assert.ok(await find(q, null, { p_sort: 'unanswered' }));
  const r = await reply(b, q);
  assert.ok(!(await find(q, null, { p_sort: 'unanswered' })));
  await rpc(m, 'mod_set_hidden', { p_kind: 'reply', p_id: r, p_hidden: true });
  assert.equal((await find(q, null, { p_sort: 'unanswered' })).reply_count, 3);
  await refuses(rpc(a, 'accept_reply', { p_post: q, p_reply: r }), /^MM_INPUT/);
});
test('people hear about answers, accepted answers and follow-ups', async () => {
  const [a, b, c] = [await student(), await student(), await student()];
  const q = await ask(a), r = await reply(b, q); await reply(c, q);
  assert.equal((await rpc(a, 'me')).unread, 2);
  const n = await rpc(a, 'my_notices');
  assert.deepEqual([n.unread, n.items[1].kind, n.items[1].reply_id, n.items[1].seen, n.items[1].author.handle], [2, 'reply', r, false, String(b)]);
  await rpc(a, 'mark_notices_seen');
  assert.equal((await rpc(a, 'me')).unread, 0);
  await rpc(a, 'accept_reply', { p_post: q, p_reply: r });
  await rpc(a, 'accept_reply', { p_post: q, p_reply: null });
  await rpc(a, 'accept_reply', { p_post: q, p_reply: r });
  assert.deepEqual((await rpc(b, 'my_notices')).items.map((x) => x.kind), ['accepted'], 'once, however often it is changed');
  const f = await reply(a, q, 'One more thing');
  for (const u of [b, c]) assert.equal((await rpc(u, 'my_notices')).items[0].reply_id, f);
  assert.equal((await rpc(a, 'me')).unread, 0, 'and nobody hears about themselves');
});

// ── Points ───────────────────────────────────────────────────────────────────────────────────
test('points come from helping others, never from yourself', async () => {
  const [a, b] = [await student(), await student()];
  const own = await ask(a); let last; for (let i = 0; i < 3; i++) last = await reply(a, own, 'Me again ' + i);
  await rpc(a, 'accept_reply', { p_post: own, p_reply: last });
  let p = await rpc(null, 'get_profile', { p_handle: String(a) });
  assert.deepEqual([p.points, p.answers, p.accepted], [0, 0, 0]);
  const q = await ask(b), r = await reply(a, q); await reply(a, q, 'And another');
  p = await rpc(null, 'get_profile', { p_handle: String(a) });
  assert.deepEqual([p.points, p.answers], [2, 1], 'two replies to one question count once');
  await rpc(b, 'accept_reply', { p_post: q, p_reply: r }); await rpc(b, 'toggle_vote', { p_kind: 'reply', p_id: r });
  p = await rpc(null, 'get_profile', { p_handle: String(a).toUpperCase() });
  assert.deepEqual([p.points, p.answers, p.accepted], [13, 1, 1]);
  const board = await rpc(null, 'leaderboard', { p_days: 30, p_limit: 50 });
  assert.deepEqual(board.find((x) => x.handle === String(a)), { handle: String(a), role: 'member', batch: 2022, degree: 'f', points: 13, answers: 1, accepted: 1 });
  assert.ok(board.every((x, i) => !i || board[i - 1].points >= x.points) && !board.some((x) => x.points <= 0));
  await rpc(b, 'toggle_vote', { p_kind: 'reply', p_id: r });
  assert.equal((await rpc(null, 'leaderboard', { p_days: 30, p_limit: 50 })).find((x) => x.handle === String(a)).points, 12, 'saved totals are refreshed after a change');
  assert.equal((await rpc(null, 'leaderboard', { p_days: null, p_limit: 50 })).find((x) => x.handle === String(a)).points, 12);
});

// ── Ratings and links ────────────────────────────────────────────────────────────────────────
test('ratings: one each, averages held back until five', async () => {
  const us = []; for (let i = 0; i < 5; i++) us.push(await student());
  const rate = (u, d, o = {}) => rpc(u, 'save_review', { p_kind: 'course', p_target: 'CS F320', p_term: '2024-25 Sem 1', p_difficulty: d, p_workload: 4, p_grading: null, p_usefulness: 5, p_recommend: true, p_body: null, p_anonymous: true, ...o });
  for (let i = 0; i < 4; i++) await rate(us[i], 2);
  await rate(us[0], 5, { p_recommend: false, p_body: 'Tough but worth it.' }); // an edit, not a second rating
  assert.deepEqual((await rpc(null, 'review_stats', { p_kind: 'course' }))['CS F320'], { n: 4 });
  await rate(us[4], 3, { p_term: '2024-25 Sem 2' });
  assert.deepEqual((await rpc(null, 'review_stats', { p_kind: 'course' }))['CS F320'], { n: 5, difficulty: 2.8, workload: 4, grading: null, usefulness: 5, recommend: 0.8, terms: { '2024-25 Sem 1': 4, '2024-25 Sem 2': 1 } });
  const l = await rpc(us[1], 'list_reviews', { p_kind: 'course', p_target: 'CS F320' });
  assert.deepEqual([l.items.length, l.items[0].author, l.items[0].body, l.items[0].mine], [1, null, 'Tough but worth it.', false], 'only written ones are listed');
  assert.deepEqual([l.mine.difficulty, l.mine.recommend, l.mine.author_id], [2, true, undefined]);
  await refuses(rate(us[0], 6), /^MM_INPUT/); await refuses(rate(us[0], '3'), /^MM_INPUT/); await refuses(rate(us[0], 3, { p_target: 'XX F999' }), /^MM_INPUT/); await refuses(rate(us[0], 3, { p_term: 'last year' }), /^MM_INPUT/);
  await refuses(rpc(us[1], 'delete_review', { p_id: l.items[0].id }), /^MM_FORBIDDEN/);
  await rpc(us[0], 'delete_review', { p_id: l.items[0].id });
  assert.deepEqual((await rpc(null, 'review_stats', { p_kind: 'course' }))['CS F320'], { n: 4 });
});
test('links: https only, once per course', async () => {
  const [a, b] = [await student(), await student()];
  const add = (u, url) => rpc(u, 'add_resource', { p_course: 'CS F320', p_title: 'Lecture notes', p_url: url, p_kind: 'notes' });
  await refuses(add(a, 'http://example.com/notes'), /^MM_INPUT: links/);
  const n = await add(a, 'https://example.com/notes');
  await refuses(add(b, 'https://example.com/notes'), /^MM_INPUT: someone already/);
  const [l] = await rpc(null, 'list_resources', { p_course: 'CS F320' });
  assert.deepEqual([l.id, l.author.handle, l.mine], [n, String(a), false]);
  await refuses(rpc(b, 'delete_resource', { p_id: n }), /^MM_FORBIDDEN/);
  await rpc(a, 'delete_resource', { p_id: n });
  assert.deepEqual(await rpc(null, 'list_resources', { p_course: 'CS F320' }), []);
});

// ── Reports and moderation ───────────────────────────────────────────────────────────────────
test('reports hide a post until a moderator looks', async () => {
  const [a, m, ...r] = []; for (let i = 0; i < 0; i++);
  const author = await student(), mod = await student(), rs = []; for (let i = 0; i < 4; i++) rs.push(await student());
  await role(mod, 'mod');
  const q = await ask(author, { p_kind: 'discussion', p_title: 'A post some people dislike' });
  const report = (u, why = 'spam') => rpc(u, 'report', { p_kind: 'post', p_id: q, p_reason: why });
  await refuses(report(author), /^MM_INPUT: that is yours/);
  for (const u of rs.slice(0, 3)) await report(u);
  assert.ok(await find(q), 'brand-new accounts do not count towards the three');
  await old(...rs);
  await report(rs[3], 'abuse');
  assert.ok(!(await find(q)));
  assert.equal(await rpc(null, 'get_thread', { p_id: q }), null);
  assert.ok((await find(q, author)).hidden, 'its author still sees it');
  const queue = await rpc(mod, 'mod_queue'), g = queue.find((x) => x.kind === 'post' && x.id === q);
  assert.deepEqual([g.count, g.reasons.sort(), g.item.author, g.item.hidden, g.item.thread], [4, ['abuse', 'spam'], String(author), true, q]);
  assert.ok((await rpc(mod, 'me')).queue >= 1);
  const n = (await rpc(author, 'my_notices')).items;
  assert.deepEqual(n.map((x) => [x.kind, x.reason]), [['hidden', 'abuse, spam']], 'told once, with the reasons');
  await rpc(mod, 'mod_set_hidden', { p_kind: 'post', p_id: q, p_hidden: false });
  assert.ok(await find(q));
  assert.equal((await rpc(author, 'my_notices')).items[0].kind, 'restored');
  for (const u of rs.slice(0, 3)) await report(u);
  assert.ok(await find(q), 'what a moderator kept stays up');
  assert.equal((await rpc(mod, 'mod_queue')).find((x) => x.id === q && x.kind === 'post').count, 3, 'but it can be reported again');
  await rpc(mod, 'mod_dismiss', { p_kind: 'post', p_id: q });
  assert.ok(!(await rpc(mod, 'mod_queue')).some((x) => x.id === q && x.kind === 'post'));
  const h = await rpc(mod, 'mod_history');
  for (const act of ['auto-hide', 'restore', 'dismiss']) assert.ok(h.some((x) => x.action === act && x.target === q), act);
  assert.equal(h.find((x) => x.action === 'restore').by, String(mod));
});
test('a moderator deleting something tells its author', async () => {
  const [a, b, mod] = [await student(), await student(), await student()]; await role(mod, 'mod');
  const q = await ask(a), r = await reply(b, q);
  await rpc(mod, 'delete_reply', { p_id: r });
  assert.deepEqual((await rpc(b, 'my_notices')).items.map((x) => x.kind), ['removed']);
  await reply(b, q); await rpc(mod, 'delete_post', { p_id: q });
  assert.equal(await rpc(null, 'get_thread', { p_id: q }), null, 'and takes the thread out of sight');
  assert.ok((await rpc(a, 'my_notices')).items.some((x) => x.kind === 'removed'));
});
test('messages, appeals and errors reach moderators', async () => {
  const [a, mod] = [await student(), await student()]; await role(mod, 'mod');
  await rpc(null, 'send_feedback', { p_kind: 'problem', p_message: 'The Physics page has a typo.', p_page: '/minors/physics/' });
  await refuses(rpc(null, 'send_feedback', { p_kind: 'appeal', p_message: 'Let me in please' }), /^MM_AUTH/);
  await rpc(a, 'send_feedback', { p_kind: 'appeal', p_message: 'It is my honest view.' });
  const box = await rpc(mod, 'mod_inbox');
  assert.deepEqual(box.map((x) => [x.kind, x.by]), [['appeal', String(a)], ['problem', null]]);
  for (const x of box) await rpc(mod, 'mod_inbox_done', { p_id: x.id });
  assert.deepEqual(await rpc(mod, 'mod_inbox'), []);
  for (let i = 0; i < 3; i++) await rpc(null, 'log_error', { p_message: 'TypeError: x is undefined', p_page: '/community/?q=secret' });
  const [e] = await rpc(mod, 'mod_errors');
  assert.deepEqual([e.n, e.page], [3, '/community/']);
});
test('roles', async () => {
  const [a, mod, admin] = [await student(), await student(), await student()]; await role(mod, 'mod'); await role(admin, 'admin');
  await refuses(rpc(mod, 'admin_set_role', { p_handle: String(mod), p_role: 'admin' }), /^MM_FORBIDDEN/);
  await refuses(rpc(admin, 'admin_set_role', { p_handle: String(admin), p_role: 'member' }), /make someone else an admin first/);
  await refuses(rpc(mod, 'mod_ban', { p_handle: String(admin), p_banned: true }), /^MM_INPUT/);
  await rpc(admin, 'admin_set_role', { p_handle: String(a).toLowerCase(), p_role: 'mod' });
  assert.equal((await rpc(a, 'me')).role, 'mod');
});

// ── Profiles, limits, leaving ────────────────────────────────────────────────────────────────
test('profiles', async () => {
  const [a, b] = [await student(), await student()];
  await refuses(rpc(a, 'update_me', { p_handle: 'SiteAdmin' }), /^MM_INPUT: please pick/);
  await refuses(rpc(a, 'update_me', { p_handle: 'a b' }), /^MM_INPUT: handles/);
  await refuses(rpc(a, 'update_me', { p_handle: String(b).toUpperCase() }), /^MM_INPUT: that handle is taken/);
  const me = await rpc(a, 'update_me', { p_handle: 'Ravi_25', p_branch: 'ECE', p_bio: 'Second year', p_show_batch: false });
  assert.deepEqual([me.handle, me.show_batch], ['Ravi_25', false]);
  const p = await rpc(null, 'get_profile', { p_handle: 'ravi_25' });
  assert.deepEqual([p.batch, p.degree, p.branch], [null, null, 'ECE']);
  assert.ok(!/@|email|"id":"/.test(JSON.stringify({ ...p, replies: [] })));
  assert.equal(await rpc(null, 'get_profile', { p_handle: 'nobody-here' }), null);
});
test('daily limits hold, even for requests sent at the same moment', async () => {
  const a = await student();
  const tries = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => ask(a, { p_kind: 'discussion', p_title: 'Rate limit test post ' + i })));
  assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 8);
  assert.match(tries.find((t) => t.status === 'rejected').reason.message, /^MM_LIMIT: daily limit reached \(8 per day\)/);
  assert.equal((await rpc(a, 'my_activity')).posts.length, 8, 'and a refused post leaves nothing behind');
});
test('one helpful mark each, however fast someone clicks', async () => {
  const [a, b] = [await student(), await student()], q = await ask(a);
  await Promise.all(Array.from({ length: 7 }, () => rpc(b, 'toggle_vote', { p_kind: 'post', p_id: q })));
  const [{ score, n }] = await sql("select score, (select count(*) from votes where target_kind = 'post' and target_id = posts.id) n from posts where id = ?", q);
  assert.equal(score, n); assert.ok(n <= 1);
});
test('the assistant counts questions and gives some back', async () => {
  const a = await student();
  assert.deepEqual(await rpc(a, 'ai_take_quota'), { left: 19 });
  assert.deepEqual(await rpc(a, 'ai_refund'), { left: 20 });
  for (let i = 0; i < 10; i++) { await rpc(a, 'ai_take_quota'); await rpc(a, 'ai_refund'); }
  assert.deepEqual(await rpc(a, 'ai_take_quota'), { left: 13 }, 'refunds stop at five a day');
  // The website's server asks on the student's behalf with the same session.
  const r = await s.raw('/rpc/ai_take_quota', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a['__Host-mm']}.${a['mm-in']}` }, body: '{}' });
  assert.deepEqual(await r.json(), { left: 12 });
  await sql('update settings set ai_daily_total = 1');
  await refuses(rpc(a, 'ai_take_quota'), /^MM_LIMIT: the assistant has answered/);
  await sql('update settings set ai_daily_total = 400');
  assert.deepEqual(await rpc(a, 'ai_take_quota'), { left: 11 }, 'a refused question costs nothing');
});
test('deleting a question keeps other people\'s answers', async () => {
  const [a, b] = [await student(), await student()];
  const q = await ask(a), mine = await reply(a, q, 'Adding detail'), r = await reply(b, q); await rpc(b, 'toggle_vote', { p_kind: 'post', p_id: q });
  await rpc(a, 'delete_post', { p_id: q });
  const t = await rpc(null, 'get_thread', { p_id: q });
  assert.deepEqual([t.post.deleted, t.post.title, t.post.body, t.post.author, t.post.score, t.replies.length], [true, 'Deleted question', 'Deleted.', null, 0, 2]);
  assert.ok(!(await find(q)));
  await refuses(reply(b, q), /^MM_INPUT: that thread is gone/);
  assert.equal((await sql('select author_id from posts where id = ?', q))[0].author_id, null);
  await rpc(a, 'delete_reply', { p_id: mine }); await rpc(b, 'delete_reply', { p_id: r });
  assert.deepEqual(await sql('select id from posts where id = ?', q), [], 'an empty deleted thread is cleared');
  const lone = await ask(a); await rpc(a, 'delete_post', { p_id: lone });
  assert.deepEqual(await sql('select id from posts where id = ?', lone), []);
});
test('deleting an account removes everything it wrote', async () => {
  const [a, b] = [await student(), await student()], me = who(a);
  const q = await ask(b), r = await reply(a, q); await rpc(a, 'toggle_vote', { p_kind: 'post', p_id: q }); await rpc(b, 'accept_reply', { p_post: q, p_reply: r }); await rpc(b, 'toggle_vote', { p_kind: 'reply', p_id: r });
  const kept = await ask(a); await reply(b, kept);
  const gone = await ask(a, { p_anonymous: true });
  await rpc(a, 'save_review', { p_kind: 'minor', p_target: 'physics', p_term: null, p_difficulty: 3, p_workload: 3, p_grading: 3, p_usefulness: 3, p_recommend: true, p_body: 'Good.' });
  await rpc(a, 'report', { p_kind: 'post', p_id: q, p_reason: 'other' });
  await rpc(a, 'send_feedback', { p_kind: 'appeal', p_message: 'Please look at this.' });
  await rpc(a, 'delete_me');
  assert.equal(await rpc(a, 'me'), null);
  for (const [t, k] of [['users', 'id'], ['profiles', 'id'], ['sessions', 'user_id'], ['posts', 'author_id'], ['replies', 'author_id'], ['reviews', 'author_id'], ['votes', 'user_id'], ['reports', 'reporter_id'], ['quotas', 'user_id'], ['notices', 'user_id'], ['feedback', 'user_id']]) assert.deepEqual(await sql(`select 1 from ${t} where ${k} = ?`, me.id), [], t);
  const t = await rpc(null, 'get_thread', { p_id: q });
  assert.deepEqual([t.post.score, t.post.accepted_reply_id, t.replies.length, t.post.reply_count], [0, null, 0, 0]);
  assert.equal((await rpc(null, 'get_thread', { p_id: kept })).post.title, 'Deleted question');
  assert.equal(await rpc(null, 'get_thread', { p_id: gone }), null);
  assert.deepEqual(await sql("select 1 from votes where target_kind = 'reply' and target_id = ?", r), []);
  assert.ok((await sql('select fp from former')).every((f) => /^[0-9a-f]{64}$/.test(f.fp)), 'only a scrambled code stays');
});
test('leaving and coming back lifts neither a suspension nor the day\'s limits', async () => {
  const [a, mod] = [await student('f20230555'), await student()]; await role(mod, 'mod');
  const q = await ask(mod);
  for (let i = 0; i < 3; i++) await rpc(a, 'ai_take_quota');
  await rpc(mod, 'mod_ban', { p_handle: String(a), p_banned: true });
  await refuses(reply(a, q), /^MM_BANNED/);
  assert.ok((await rpc(a, 'my_activity')).posts, 'suspended members can still see their own things');
  await rpc(a, 'delete_me');
  const back = await student('F20230555');
  assert.equal(who(back).banned, true);
  assert.notEqual(who(back).id, who(a).id);
  await refuses(reply(back, q), /^MM_BANNED/);
  await rpc(back, 'send_feedback', { p_kind: 'appeal', p_message: 'Please look at my suspension.' });
  await rpc(mod, 'mod_ban', { p_handle: String(back), p_banned: false });
  assert.deepEqual(await rpc(back, 'ai_take_quota'), { left: 16 });
});

// ── Upkeep ───────────────────────────────────────────────────────────────────────────────────
test('the front page numbers add up', async () => {
  const i = await rpc(null, 'community_info');
  const n = async (q) => (await sql(`select count(*) n from ${q}`))[0].n;
  assert.deepEqual([i.members, i.posts, i.replies, i.ai_daily_per_user, i.allowed_domains], [await n('profiles'), await n('posts where hidden = 0 and deleted_at is null'), await n('replies where hidden = 0'), 20, ['pilani.bits-pilani.ac.in']]);
  const before = i.posts; await ask(await student());
  assert.equal((await rpc(null, 'community_info')).posts, before + 1);
  assert.deepEqual(await rpc(null, 'heartbeat').then(({ ok, courses, minors }) => [ok, courses, minors]), [true, 227, 16]);
});
test('the daily job clears what the privacy page says is not kept', async () => {
  const u = await student(), long = '2026-01-01T00:00:00.000Z';
  await sql("insert into quotas (user_id, bucket, day, lim) values (?, 'post', '2026-01-01', 8)", who(u).id);
  await sql("insert into former (fp, banned, day, left_at) values ('plain', 0, '2026-01-01', ?1), ('suspended', 1, '2026-01-01', ?1)", long);
  await sql("insert into errors (fp, message, last_at) values ('e', 'old', ?)", long);
  await sql("insert into feedback (kind, message, resolved_at) values ('problem', 'dealt with', ?)", long);
  await sql("update sessions set expires_at = ? where user_id = ?", long, who(u).id);
  await (await s.mf.getWorker()).scheduled({ cron: '53 21 * * *' });
  const left = async (q) => (await sql(`select count(*) n from ${q}`))[0].n;
  assert.deepEqual([await left("quotas where day = '2026-01-01'"), await left("former where fp = 'plain'"), await left("former where fp = 'suspended'"), await left("errors where fp = 'e'"), await left("feedback where message = 'dealt with'"), await left(`sessions where user_id = '${who(u).id}'`)], [0, 0, 1, 0, 0, 0]);
});
test('every count in the database matches what it counts', async () => {
  assert.deepEqual(await sql(`select id from posts p where reply_count <> (select count(*) from replies r where r.post_id = p.id and r.hidden = 0)
    or score <> (select count(*) from votes v where v.target_kind = 'post' and v.target_id = p.id)
    or (deleted_at is null and answer_count <> (select count(*) from replies r where r.post_id = p.id and r.hidden = 0 and r.author_id is not p.author_id))`), []);
  assert.deepEqual(await sql("select id from replies r where score <> (select count(*) from votes v where v.target_kind = 'reply' and v.target_id = r.id)"), []);
  assert.deepEqual(await sql('pragma foreign_key_check'), []);
});
test('sign-in says so when it is not set up', async () => {
  const off = await start({ google: false });
  try {
    assert.deepEqual(await (await off.raw('/auth/status')).json(), { google: false });
    assert.match((await off.raw('/auth/google?next=/plan/')).headers.get('location'), /signin\/\?error=off&next=%2Fplan%2F/);
  } finally { await off.stop(); }
  assert.deepEqual(await (await s.raw('/auth/status')).json(), { google: true });
});
