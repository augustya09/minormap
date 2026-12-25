// Everything the website can ask of the database. Each function checks who is asking, checks what they sent,
// and returns plain JSON in which anonymous authors are masked. Nothing about a person can be read except their
// chosen handle, and their entry year and degree if they leave "show batch" on.
import { ago, bad, clean, Ctx, cut, Fail, id, link, NOW, sha256, size, sized, TODAY, whole } from './db';
import { searchQuery } from './search';

type Args = Record<string, any>;
type Fn = (c: Ctx, a: Args) => Promise<unknown>;

const KINDS = ['question', 'discussion', 'showcase', 'story'];
const TABLES: Record<string, string> = { post: 'posts', reply: 'replies', review: 'reviews', resource: 'resources' };
const REASONS = ['spam', 'abuse', 'wrong', 'personal', 'other'];
const EVERY = '0000';

// ── Shapes ───────────────────────────────────────────────────────────────────────────────────
/** Columns for the author of row `t`, and the join they need. Batch and degree only leave the database if the author shows them. */
const AUTHOR = 'a.handle as a_handle, a.role as a_role, case when a.show_batch then a.batch end as a_batch, case when a.show_batch then a.degree end as a_degree';
const by = (t: string) => `left join profiles a on a.id = ${t}.author_id`;
const author = (r: any) => (r.anonymous || !r.a_handle ? null : { handle: r.a_handle, role: r.a_role, batch: r.a_batch, degree: r.a_degree });
/** Whether person ?1 marked row `t` helpful. */
const voted = (kind: string, t: string) => `exists (select 1 from votes v where v.user_id = ?1 and v.target_kind = '${kind}' and v.target_id = ${t}.id) as voted`;

const POST = (full: boolean) => `p.id, p.kind, p.title, ${full ? 'p.body' : 'substr(p.body, 1, 240) as body'}, p.minor_id, p.course_code, p.url, p.author_id, p.anonymous,
  p.score, p.reply_count, p.accepted_reply_id, p.hidden, p.created_at, p.edited_at, p.last_activity_at, p.deleted_at, ${AUTHOR}, ${voted('post', 'p')}`;
const post = (r: any, uid: string | null) => ({
  id: r.id, kind: r.kind, title: r.title, body: r.body, minor_id: r.minor_id, course_code: r.course_code, url: r.url,
  author: author(r), anonymous: !!r.anonymous, deleted: r.deleted_at !== null, score: r.score, reply_count: r.reply_count,
  accepted_reply_id: r.accepted_reply_id, hidden: !!r.hidden, created_at: r.created_at, edited_at: r.edited_at,
  last_activity_at: r.last_activity_at, mine: uid !== null && r.author_id === uid, voted: !!r.voted,
});
/** Someone other than the asker replied, or the asker marked an answer. */
const ANSWERED = '(p.answer_count > 0 or exists (select 1 from replies x where x.id = p.accepted_reply_id and x.hidden = 0))';

// ── Moderation pieces ────────────────────────────────────────────────────────────────────────
type Item = { author: string | null; post: number | null; reply: number | null; label: string; hidden: number; score: number; cleared: string | null };
/** Who wrote something, which thread it is in, and what to call it when telling them about it. */
async function item(c: Ctx, kind: unknown, n: unknown): Promise<Item> {
  const sql = {
    post: 'select author_id as author, id as post, null as reply, title as label, hidden, score, cleared_at as cleared from posts where id = ?',
    reply: 'select x.author_id as author, x.post_id as post, x.id as reply, p.title as label, x.hidden, x.score, x.cleared_at as cleared from replies x join posts p on p.id = x.post_id where x.id = ?',
    review: "select x.author_id as author, null as post, null as reply, coalesce(m.name, x.target_id) as label, x.hidden, x.score, x.cleared_at as cleared from reviews x left join minors m on x.target_kind = 'minor' and m.id = x.target_id where x.id = ?",
    resource: 'select author_id as author, null as post, null as reply, title as label, hidden, score, cleared_at as cleared from resources where id = ?',
  }[kind as 'post'];
  if (!sql || !Object.hasOwn(TABLES, kind as string)) throw bad('unknown item');
  const r = await c.one<Item>(sql, id(n));
  if (!r) throw bad('that item is gone');
  return r;
}
const notify = (c: Ctx, user: string | null, kind: string, target: string, n: number, i: Pick<Item, 'post' | 'reply' | 'label'>, reason: string | null = null) =>
  user && c.q('insert into notices (user_id, kind, target_kind, target_id, post_id, reply_id, label, reason) values (?, ?, ?, ?, ?, ?, ?, ?)', user, kind, target, n, i.post, i.reply, cut(i.label, 160), cut(reason, 200));
const log = (c: Ctx, mod: string | null, action: string, kind: string | null, n: number | null, detail: string | null) =>
  c.q('insert into mod_log (mod_id, action, target_kind, target_id, detail) values (?, ?, ?, ?, ?)', mod, action, kind, n, cut(detail, 300));

const known = async (c: Ctx, minor: string | null, course: string | null) => {
  const r = await c.one('select ?1 is null or exists (select 1 from minors where id = ?1) as m, ?2 is null or exists (select 1 from courses where code = ?2) as k', minor, course);
  if (!r.m) throw bad('unknown minor');
  if (!r.k) throw bad('unknown course');
};
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

// ── Points ───────────────────────────────────────────────────────────────────────────────────
// 2 for each question you answered (once per question), 10 when the asker marks your answer, 1 for each helpful
// mark. Nothing you do on your own question counts. ?1 is the earliest date; `who` narrows it to one person.
const POINTS = (who = '') => `
  select author_id, sum(pts) + 2 * sum(ans) + 10 * sum(acc) as points, sum(ans) as answers, sum(acc) as accepted from (
    select author_id, score as pts, 0 as ans, 0 as acc from posts x where anonymous = 0 and hidden = 0 and author_id is not null and created_at >= ?1 ${who}
    union all
    select x.author_id, sum(x.score), max(p.kind = 'question' and x.author_id is not p.author_id), max(x.author_id is not p.author_id and p.accepted_reply_id is x.id)
      from replies x join posts p on p.id = x.post_id where x.anonymous = 0 and x.hidden = 0 and p.hidden = 0 and x.created_at >= ?1 ${who} group by x.author_id, p.id
    union all
    select author_id, score, 0, 0 from reviews x where anonymous = 0 and hidden = 0 and created_at >= ?1 ${who}
    union all
    select author_id, score, 0, 0 from resources x where hidden = 0 and created_at >= ?1 ${who}
  ) group by author_id`;

const deletePost: Fn = async (c, a) => {
  const me = c.member(), n = id(a.p_id);
  const p = await c.one('select author_id, title, exists (select 1 from replies r where r.post_id = p.id and r.author_id is not p.author_id) as answered from posts p where id = ?', n);
  const own = p?.author_id === me.id;
  if (!p || !(own || c.isMod)) throw new Fail('MM_FORBIDDEN', 'you can only delete your own posts');
  await c.write(
    !own && log(c, me.id, 'delete', 'post', n, p.title),
    !own && notify(c, p.author_id, 'removed', 'post', n, { post: null, reply: null, label: p.title }),
    // With other people's answers under it, only the question goes. A moderator's delete also takes the thread out of sight.
    p.answered ? c.q(`update posts set deleted_at = coalesce(deleted_at, ${NOW}), hidden = max(hidden, ?) where id = ?`, !own, n) : c.q('delete from posts where id = ?', n),
  );
};

/** Deleting a review or a link: your own, or anyone's if you moderate. */
const remove = (kind: 'review' | 'resource', refusal: string): Fn => async (c, a) => {
  const me = c.member(), i = await item(c, kind, a.p_id), n = id(a.p_id), own = i.author === me.id;
  if (!own && !c.isMod) throw new Fail('MM_FORBIDDEN', refusal);
  await c.write(
    !own && log(c, me.id, 'delete', kind, n, i.label),
    !own && notify(c, i.author, 'removed', kind, n, i),
    c.q(`delete from ${TABLES[kind]} where id = ?`, n),
  );
};

export const api: Record<string, Fn> = {
  // ── Reading ────────────────────────────────────────────────────────────────────────────────
  community_info: (c) => c.cached('info', async () => {
    const r = await c.one(`select allowed_domains, ai_daily_per_user,
      (select count(*) from profiles) as members,
      (select count(*) from posts where hidden = 0 and deleted_at is null) as posts,
      (select count(*) from posts where kind = 'question' and hidden = 0 and deleted_at is null) as questions,
      (select count(*) from posts p where kind = 'question' and hidden = 0 and deleted_at is null and ${ANSWERED}) as answered,
      (select count(*) from replies where hidden = 0) as replies,
      (select count(*) from reviews where hidden = 0) as reviews,
      (select count(*) from resources where hidden = 0) as resources
      from settings`);
    return { ...r, allowed_domains: JSON.parse(r.allowed_domains) };
  }),

  async me(c) {
    if (!c.me) return null;
    const r = await c.one(`select p.*, u.email, (select count(*) from notices n where n.user_id = p.id and n.seen_at is null) as unread,
      case when p.role in ('mod', 'admin') then (select count(*) from (select distinct target_kind, target_id from reports where resolved_at is null))
        + (select count(*) from feedback where resolved_at is null) else 0 end as queue
      from profiles p join users u on u.id = p.id where p.id = ?`, c.uid);
    return r && { ...r, show_batch: !!r.show_batch, banned: !!r.banned };
  },

  async list_posts(c, a) {
    const where = ['p.deleted_at is null'], args: (string | number | null)[] = [c.uid];
    const and = (sql: string, v: string | number) => { args.push(v); where.push(sql.replace('$', `?${args.length}`)); };
    if (str(a.p_kind)) and('p.kind = $', a.p_kind);
    if (str(a.p_minor)) and('p.minor_id = $', a.p_minor);
    if (str(a.p_course)) and('p.course_code = $', a.p_course);
    if (str(a.p_author)) and('p.anonymous = 0 and p.author_id = (select id from profiles where handle = $)', a.p_author);
    if (!c.isMod) where.push('(p.hidden = 0 or p.author_id = ?1)');
    if (a.p_sort === 'unanswered') where.push(`p.kind = 'question' and not ${ANSWERED}`);
    let from = 'posts p', best = '';
    if (clean(a.p_q)) {
      const q = searchQuery(a.p_q);
      if (!q) return { items: [], total: 0 };
      from = 'posts_fts f join posts p on p.id = f.rowid';
      and('posts_fts match $', q);
      if (a.p_sort === 'relevance') best = 'bm25(posts_fts, 4.0, 3.0, 1.0), '; // a match in the title counts most
    }
    const first = ({ top: 'p.score desc, ', new: 'p.created_at desc, ', unanswered: 'p.created_at desc, ' } as Record<string, string>)[a.p_sort] ?? best;
    const cond = where.join(' and ');
    const [items, total] = await c.batch(
      c.q(`select ${POST(false)} from ${from} ${by('p')} where ${cond} order by ${first}p.last_activity_at desc, p.id desc limit ${whole(a.p_limit, 20, 1, 50)} offset ${whole(a.p_offset, 0, 0, 100000)}`, ...args),
      c.q(`select count(*) as n from ${from} where ${cond} and ?1 is ?1`, ...args),
    );
    return { items: items.results.map((r) => post(r, c.uid)), total: total.results[0].n };
  },

  async get_thread(c, a) {
    const n = Number(a.p_id);
    if (!Number.isSafeInteger(n) || n < 1) return null;
    const [ps, rs] = await c.batch(
      c.q(`select ${POST(true)} from posts p ${by('p')} where p.id = ?2`, c.uid, n),
      c.q(`select r.*, ${AUTHOR}, ${voted('reply', 'r')} from replies r ${by('r')} join posts p on p.id = r.post_id
        where r.post_id = ?2 order by r.id is p.accepted_reply_id desc, r.score desc, r.created_at, r.id`, c.uid, n),
    );
    const p = ps.results[0], uid = c.uid;
    if (!p || (p.hidden && !c.isMod && (uid === null || p.author_id !== uid))) return null;
    return {
      post: post(p, uid),
      replies: rs.results.filter((r) => !r.hidden || c.isMod || r.author_id === uid).map((r) => ({
        id: r.id, body: r.body, author: author(r), anonymous: !!r.anonymous, is_op: r.author_id === p.author_id && r.anonymous === p.anonymous,
        score: r.score, hidden: !!r.hidden, created_at: r.created_at, edited_at: r.edited_at, accepted: r.id === p.accepted_reply_id,
        mine: r.author_id === uid, voted: !!r.voted,
      })),
      can_moderate: c.isMod,
    };
  },

  // Threads about one course or minor, for the course and minor pages.
  async related_posts(c, a) {
    const minor = str(a.p_minor), course = str(a.p_course);
    if (!minor && !course) return [];
    const rows = await c.all(`select ${POST(false)} from posts p ${by('p')} where p.hidden = 0 and p.deleted_at is null and (p.minor_id = ?2 or p.course_code = ?3)
      order by p.last_activity_at desc limit ${whole(a.p_limit, 5, 1, 20)}`, c.uid, minor, course);
    return rows.map((r) => post(r, c.uid));
  },

  // Averages stay back until enough people have rated: until then only the count goes out.
  review_stats(c, a) {
    const kind = a.p_kind === 'minor' ? 'minor' : 'course';
    return c.cached(`stats:${kind}`, async () => {
      const [rows, terms] = await c.batch(
        c.q(`select target_id, count(*) as n, avg(difficulty) as difficulty, avg(workload) as workload, avg(grading) as grading, avg(usefulness) as usefulness, avg(recommend) as recommend,
          count(*) >= (select min_ratings from settings) as enough from reviews where target_kind = ? and hidden = 0 group by target_id`, kind),
        c.q('select target_id, term, count(*) as n from reviews where target_kind = ? and hidden = 0 and term is not null group by target_id, term', kind),
      );
      const round = (v: number | null, d: number) => (v === null ? null : Number(v.toFixed(d)));
      return Object.fromEntries(rows.results.map((r) => {
        if (!r.enough) return [r.target_id, { n: r.n }];
        const t = terms.results.filter((x) => x.target_id === r.target_id).map((x) => [x.term, x.n]);
        return [r.target_id, { n: r.n, difficulty: round(r.difficulty, 2), workload: round(r.workload, 2), grading: round(r.grading, 2), usefulness: round(r.usefulness, 2), recommend: round(r.recommend, 3), terms: t.length ? Object.fromEntries(t) : null }];
      }));
    });
  },

  // Only written reviews are listed. A rating with no words counts towards the average and nothing else.
  async list_reviews(c, a) {
    const uid = c.uid, kind = str(a.p_kind), target = str(a.p_target);
    const [rows, own] = await c.batch(
      c.q(`select r.*, ${AUTHOR}, ${voted('review', 'r')} from reviews r ${by('r')} where r.target_kind = ?2 and r.target_id = ?3 and r.body is not null
        ${c.isMod ? '' : 'and (r.hidden = 0 or r.author_id = ?1)'} order by ${a.p_sort === 'new' ? 'r.created_at desc, ' : ''}r.score desc, r.created_at desc
        limit ${whole(a.p_limit, 20, 1, 50)} offset ${whole(a.p_offset, 0, 0, 100000)}`, uid, kind, target),
      c.q('select * from reviews where author_id = ? and target_kind = ? and target_id = ?', uid, kind, target),
    );
    const shape = (r: any) => ({
      id: r.id, term: r.term, difficulty: r.difficulty, workload: r.workload, grading: r.grading, usefulness: r.usefulness, recommend: !!r.recommend,
      body: r.body, anonymous: !!r.anonymous, score: r.score, hidden: !!r.hidden, created_at: r.created_at, updated_at: r.updated_at,
    });
    return {
      items: rows.results.map((r) => ({ ...shape(r), author: author(r), mine: uid !== null && r.author_id === uid, voted: !!r.voted })),
      mine: own.results[0] ? { ...shape(own.results[0]), target_kind: kind, target_id: target } : null,
      can_moderate: c.isMod,
    };
  },

  async list_resources(c, a) {
    const rows = await c.all(`select r.*, 0 as anonymous, ${AUTHOR}, ${voted('resource', 'r')} from resources r ${by('r')}
      where r.course_code = ?2 ${c.isMod ? '' : 'and (r.hidden = 0 or r.author_id = ?1)'} order by r.score desc, r.created_at desc`, c.uid, str(a.p_course));
    return rows.map((r) => ({ id: r.id, title: r.title, url: r.url, kind: r.kind, score: r.score, author: author(r), created_at: r.created_at, hidden: !!r.hidden, mine: c.uid !== null && r.author_id === c.uid, voted: !!r.voted }));
  },

  leaderboard(c, a) {
    const days = a.p_days === null || a.p_days === undefined ? null : whole(a.p_days, 30, 1, 3650), limit = whole(a.p_limit, 20, 1, 100);
    return c.cached(`board:${days}:${limit}`, () => c.all(`select p.handle, p.role, case when p.show_batch then p.batch end as batch, case when p.show_batch then p.degree end as degree, t.points, t.answers, t.accepted
      from (${POINTS()}) t join profiles p on p.id = t.author_id where t.points > 0 and p.banned = 0 order by t.points desc, t.accepted desc, p.handle limit ${limit}`,
      days === null ? EVERY : new Date(Date.now() - days * 86400e3).toISOString()));
  },

  async get_profile(c, a) {
    const p = await c.one('select * from profiles where handle = ?', str(a.p_handle));
    if (!p) return null;
    const [pts, rs] = await c.batch(
      c.q(POINTS('and x.author_id = ?2'), EVERY, p.id),
      c.q(`select r.id, r.post_id, p.title, substr(r.body, 1, 200) as body, r.score, p.accepted_reply_id is r.id as accepted, r.created_at from replies r join posts p on p.id = r.post_id
        where r.author_id = ? and r.anonymous = 0 and r.hidden = 0 and p.hidden = 0 order by r.created_at desc limit 20`, p.id),
    );
    const t = pts.results[0];
    return {
      handle: p.handle, role: p.role, branch: p.branch, bio: p.bio, batch: p.show_batch ? p.batch : null, degree: p.show_batch ? p.degree : null,
      joined: `${p.created_at.slice(0, 7)}-01T00:00:00.000Z`, banned: !!p.banned, points: t?.points ?? 0, answers: t?.answers ?? 0, accepted: t?.accepted ?? 0,
      replies: rs.results.map((r) => ({ ...r, accepted: !!r.accepted })),
    };
  },

  // ── Your own page. Suspended members can still see (and delete) their own things. ──────────
  async my_activity(c) {
    const me = c.signedIn();
    const [ps, rv, rs] = await c.batch(
      c.q(`select ${POST(false)} from posts p ${by('p')} where p.author_id = ?1 order by p.last_activity_at desc`, me.id),
      c.q('select id, target_kind as kind, target_id as target, recommend, created_at from reviews where author_id = ? order by id desc', me.id),
      c.q('select id, course_code as course, title, url from resources where author_id = ? order by id desc', me.id),
    );
    return { posts: ps.results.map((r) => post(r, me.id)), reviews: rv.results.map((r) => ({ ...r, recommend: !!r.recommend })), resources: rs.results };
  },

  async my_notices(c) {
    const me = c.signedIn();
    const [n, rows] = await c.batch(
      c.q('select count(*) as n from notices where user_id = ? and seen_at is null', me.id),
      c.q(`select n.*, p.title, substr(r.body, 1, 200) as body, r.anonymous, ${AUTHOR} from notices n left join posts p on p.id = n.post_id left join replies r on r.id = n.reply_id ${by('r')}
        where n.user_id = ? and not (n.kind = 'reply' and coalesce(r.hidden, 0)) order by n.id desc limit 40`, me.id),
    );
    return {
      unread: n.results[0].n,
      items: rows.results.map((r) => ({
        id: r.id, kind: r.kind, target_kind: r.target_kind, target_id: r.target_id, post_id: r.post_id, reply_id: r.reply_id, label: r.title ?? r.label, reason: r.reason,
        body: r.kind === 'reply' ? r.body : null, author: r.kind === 'reply' ? author(r) : null, seen: r.seen_at !== null, created_at: r.created_at,
      })),
    };
  },
  async mark_notices_seen(c) { await c.q(`update notices set seen_at = ${NOW} where user_id = ? and seen_at is null`, c.signedIn().id).run(); },

  async update_me(c, a) {
    const me = c.member(), h = clean(a.p_handle);
    if (!h || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$/.test(h)) throw bad('handles are 3–24 letters, digits, - or _');
    if (/(admin|moderator|minormap|official|augsd)/i.test(h) && h.toLowerCase() !== me.handle.toLowerCase()) throw bad('please pick a handle that does not look official');
    try {
      await c.write(c.q('update profiles set handle = ?, branch = ?, bio = ?, show_batch = ? where id = ?', h, cut(clean(a.p_branch), 40), cut(clean(a.p_bio), 280), a.p_show_batch !== false, me.id));
    } catch (e: any) {
      if (/UNIQUE constraint failed: profiles.handle/.test(e?.message)) throw bad('that handle is taken');
      throw e;
    }
    return api.me(c, {});
  },
  // Triggers in the database keep other people's answers, and a fingerprint if there is a suspension or a limit to remember.
  async delete_me(c) { await c.write(c.q('delete from users where id = ?', c.signedIn().id)); },

  // ── Posts and replies ──────────────────────────────────────────────────────────────────────
  async create_post(c, a) {
    const me = c.member();
    if (!KINDS.includes(a.p_kind)) throw bad('unknown kind of post');
    const minor = str(a.p_minor), course = str(a.p_course), url = link(a.p_url);
    const title = sized(a.p_title, 8, 160, 'titles need 8 to 160 characters'), body = sized(a.p_body, 1, 8000, 'write something in the body (up to 8,000 characters)');
    await known(c, minor, course);
    const [, made] = await c.write(c.take('post', 8), c.q('insert into posts (kind, title, body, minor_id, course_code, url, author_id, anonymous) values (?, ?, ?, ?, ?, ?, ?, ?) returning id', a.p_kind, title, body, minor, course, url, me.id, a.p_anonymous === true));
    return made.results[0].id;
  },
  async edit_post(c, a) {
    const me = c.member(), url = link(a.p_url);
    const title = sized(a.p_title, 8, 160, 'titles need 8 to 160 characters'), body = sized(a.p_body, 1, 8000, 'write something in the body (up to 8,000 characters)');
    const [r] = await c.write(c.q(`update posts set title = ?, body = ?, url = ?, edited_at = ${NOW}, cleared_at = null where id = ? and author_id = ?`, title, body, url, id(a.p_id), me.id));
    if (!r.meta.changes) throw new Fail('MM_FORBIDDEN', 'you can only edit your own posts');
  },
  delete_post: deletePost,

  async create_reply(c, a) {
    const me = c.member(), n = id(a.p_post), body = sized(a.p_body, 1, 6000, 'replies need some text (up to 6,000 characters)');
    const p = await c.one('select author_id, title from posts where id = ? and hidden = 0 and deleted_at is null', n);
    if (!p) throw bad('that thread is gone');
    const mine = "(select max(id) from replies where post_id = ?1 and author_id = ?2)"; // the one just written
    const [, made] = await c.write(
      c.take('reply', 40),
      c.q('insert into replies (post_id, author_id, body, anonymous) values (?, ?, ?, ?) returning id', n, me.id, body, a.p_anonymous === true),
      p.author_id !== me.id
        ? p.author_id && c.q(`insert into notices (user_id, kind, target_kind, target_id, post_id, reply_id, label) select ?3, 'reply', 'reply', ${mine}, ?1, ${mine}, ?4`, n, me.id, p.author_id, p.title)
        // The author came back, so tell the people who answered.
        : c.q(`insert into notices (user_id, kind, target_kind, target_id, post_id, reply_id, label) select r.author_id, 'reply', 'reply', ${mine}, ?1, ${mine}, ?3
            from replies r where r.post_id = ?1 and r.author_id <> ?2 and r.hidden = 0 group by r.author_id order by max(r.created_at) desc limit 20`, n, me.id, p.title),
    );
    return made.results[0].id;
  },
  async edit_reply(c, a) {
    const me = c.member(), body = sized(a.p_body, 1, 6000, 'replies need some text (up to 6,000 characters)');
    const [r] = await c.write(c.q(`update replies set body = ?, edited_at = ${NOW}, cleared_at = null where id = ? and author_id = ?`, body, id(a.p_id), me.id));
    if (!r.meta.changes) throw new Fail('MM_FORBIDDEN', 'you can only edit your own replies');
  },
  async delete_reply(c, a) {
    const me = c.member(), n = id(a.p_id);
    const r = await c.one('select r.author_id, substr(r.body, 1, 200) as body, r.post_id, p.title from replies r join posts p on p.id = r.post_id where r.id = ?', n);
    const own = r?.author_id === me.id;
    if (!r || !(own || c.isMod)) throw new Fail('MM_FORBIDDEN', 'you can only delete your own replies');
    await c.write(
      !own && log(c, me.id, 'delete', 'reply', n, r.body),
      !own && notify(c, r.author_id, 'removed', 'reply', n, { post: r.post_id, reply: null, label: r.title }),
      c.q('delete from replies where id = ?', n),
    );
  },
  async accept_reply(c, a) {
    const me = c.member(), n = id(a.p_post), reply = a.p_reply === null || a.p_reply === undefined ? null : id(a.p_reply);
    const p = await c.one("select title from posts where id = ? and author_id = ? and kind = 'question'", n, me.id);
    const r = reply && (await c.one<{ author_id: string }>('select author_id from replies where id = ? and post_id = ? and hidden = 0', reply, n));
    if (!p) throw new Fail('MM_FORBIDDEN', 'only the person who asked can mark an answer');
    if (reply && !r) throw bad('that reply is not on this question');
    await c.write(
      c.q('update posts set accepted_reply_id = ? where id = ?', reply, n),
      c.q("delete from notices where post_id = ? and kind = 'accepted'", n),
      r && r.author_id !== me.id && notify(c, r.author_id, 'accepted', 'reply', reply!, { post: n, reply, label: p.title }),
    );
  },

  async toggle_vote(c, a) {
    const me = c.member(), i = await item(c, a.p_kind, a.p_id), n = id(a.p_id);
    if (i.hidden) throw bad('that item is gone');
    if (i.author === me.id) throw bad('you cannot mark your own post helpful');
    if (i.author === null) throw bad('that item is gone');
    const had = await c.one('select 1 from votes where user_id = ? and target_kind = ? and target_id = ?', me.id, a.p_kind, n);
    const now = c.q(`select score from ${TABLES[a.p_kind]} where id = ?`, n);
    const out = had
      ? await c.write(c.q('delete from votes where user_id = ? and target_kind = ? and target_id = ?', me.id, a.p_kind, n), now)
      : await c.write(c.take('vote', 300), c.q('insert into votes (user_id, target_kind, target_id) values (?, ?, ?) on conflict do nothing', me.id, a.p_kind, n), now);
    return { voted: !had, score: out[had ? 1 : 2].results[0].score };
  },

  // ── Reviews and links ──────────────────────────────────────────────────────────────────────
  async save_review(c, a) {
    const me = c.member(), kind = a.p_kind, target = str(a.p_target), term = clean(a.p_term), body = clean(a.p_body);
    if (!target || (kind !== 'course' && kind !== 'minor')) throw bad('unknown course or minor');
    if (term && !/^20\d\d-\d\d (Sem 1|Sem 2|Summer)$/.test(term)) throw bad('pick the semester from the list');
    if (body && size(body) > 3000) throw bad('reviews are up to 3,000 characters');
    const mark = (v: unknown, need: boolean) => {
      if (!need && (v === null || v === undefined)) return null;
      if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 5) throw bad('rate each part from 1 to 5');
      return v as number;
    };
    const marks = [mark(a.p_difficulty, true), mark(a.p_workload, true), mark(a.p_grading, false), mark(a.p_usefulness, false)];
    if (typeof a.p_recommend !== 'boolean') throw bad('say whether you would recommend it');
    await known(c, kind === 'minor' ? target : null, kind === 'course' ? target : null);
    const [, made] = await c.write(c.take('review', 30), c.q(`insert into reviews (author_id, target_kind, target_id, term, difficulty, workload, grading, usefulness, recommend, body, anonymous) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      on conflict (author_id, target_kind, target_id) do update set term = excluded.term, difficulty = excluded.difficulty, workload = excluded.workload, grading = excluded.grading, usefulness = excluded.usefulness,
        recommend = excluded.recommend, anonymous = excluded.anonymous, updated_at = ${NOW},
        cleared_at = case when excluded.body is reviews.body then reviews.cleared_at end, body = excluded.body -- new words are looked at afresh
      returning id`, me.id, kind, target, term, ...marks, a.p_recommend, body, a.p_anonymous !== false));
    return made.results[0].id;
  },
  delete_review: remove('review', 'you can only delete your own review'),

  async add_resource(c, a) {
    const me = c.member(), course = str(a.p_course), url = link(a.p_url), title = sized(a.p_title, 3, 120, 'give the link a label of 3 to 120 characters');
    if (!url) throw bad('links must start with https:// and be under 500 characters');
    if (!['notes', 'pyq', 'slides', 'book', 'video', 'other'].includes(a.p_kind)) throw bad('unknown kind of link');
    if (!course) throw bad('unknown course');
    await known(c, null, course);
    try {
      const [, made] = await c.write(c.take('resource', 20), c.q('insert into resources (author_id, course_code, title, url, kind) values (?, ?, ?, ?, ?) returning id', me.id, course, title, url, a.p_kind));
      return made.results[0].id;
    } catch (e: any) {
      if (/UNIQUE constraint failed: resources/.test(e?.message)) throw bad('someone already added that link for this course');
      throw e;
    }
  },
  delete_resource: remove('resource', 'you can only remove links you added'),

  // ── Reports ────────────────────────────────────────────────────────────────────────────────
  // Enough separate reports hide something until a moderator looks. To make that hard to use as a weapon: accounts
  // under a day old don't count, nor do people whose reports keep being turned down; things others marked helpful
  // need more reports; and what a moderator has kept stays up until it is edited.
  async report(c, a) {
    const me = c.member(), i = await item(c, a.p_kind, a.p_id), n = id(a.p_id);
    if (!REASONS.includes(a.p_reason)) throw bad('pick a reason');
    if (i.author === me.id) throw bad('that is yours, so you can edit or delete it instead');
    const [, , tally] = await c.batch(
      c.take('report', 30),
      c.q(`insert into reports (reporter_id, target_kind, target_id, reason, note) values (?, ?, ?, ?, ?) on conflict (reporter_id, target_kind, target_id) do update
        set reason = excluded.reason, note = excluded.note, created_at = excluded.created_at, resolved_at = null, resolved_by = null, outcome = null where reports.resolved_at is not null`, me.id, a.p_kind, n, a.p_reason, cut(clean(a.p_note), 500)),
      c.q(`select x.reason from reports x join profiles p on p.id = x.reporter_id where x.target_kind = ? and x.target_id = ? and x.resolved_at is null and p.banned = 0 and p.created_at < ${ago('1 day')}
        and (select count(*) from reports d where d.reporter_id = x.reporter_id and d.outcome = 'dismissed' and d.resolved_at > ${ago('90 days')}) < 3`, a.p_kind, n),
    );
    if (i.hidden || i.cleared !== null || tally.results.length < 3 + Math.floor(i.score / 3)) return;
    const [hid] = await c.write(c.q(`update ${TABLES[a.p_kind]} set hidden = 1 where id = ? and hidden = 0`, n));
    if (!hid.meta.changes) return; // someone else's report got there first
    const why = [...new Set(tally.results.map((r) => r.reason))].sort().join(', ');
    await c.batch(notify(c, i.author, 'hidden', a.p_kind, n, i, why), log(c, null, 'auto-hide', a.p_kind, n, why));
  },

  // ── Moderation ─────────────────────────────────────────────────────────────────────────────
  async mod_queue(c) {
    c.mod();
    const rows = await c.all(`select x.id as report, x.target_kind as kind, x.target_id as target, x.reason, x.note, x.created_at, w.handle as author,
        coalesce(p.id, r.id, v.id, s.id) as found, coalesce(p.title, s.title) as title, coalesce(p.body, r.body, v.body, s.url) as body, coalesce(p.hidden, r.hidden, v.hidden, s.hidden) as hidden,
        coalesce(p.id, r.post_id) as thread, coalesce(v.target_id, s.course_code) as about
      from reports x
      left join posts p on x.target_kind = 'post' and p.id = x.target_id left join replies r on x.target_kind = 'reply' and r.id = x.target_id
      left join reviews v on x.target_kind = 'review' and v.id = x.target_id left join resources s on x.target_kind = 'resource' and s.id = x.target_id
      left join profiles w on w.id = coalesce(p.author_id, r.author_id, v.author_id, s.author_id)
      where x.resolved_at is null order by x.created_at desc limit 1000`);
    const out = new Map<string, any>();
    for (const r of rows) {
      const key = `${r.kind}:${r.target}`;
      const g = out.get(key) ?? { kind: r.kind, id: r.target, count: 0, reasons: [], notes: [], last_at: r.created_at, report_ids: [],
        item: r.found === null ? null : { title: r.title, body: r.body, hidden: !!r.hidden, thread: r.thread, target: r.about, author: r.author } };
      g.count++; g.report_ids.push(r.report);
      if (!g.reasons.includes(r.reason)) g.reasons.push(r.reason);
      if (r.note) g.notes.push(r.note);
      out.set(key, g);
    }
    return [...out.values()].map((g) => ({ ...g, notes: g.notes.length ? g.notes : null }));
  },
  async mod_set_hidden(c, a) {
    const me = c.mod(), i = await item(c, a.p_kind, a.p_id), n = id(a.p_id), hide = a.p_hidden === true;
    const why = (await c.all('select distinct reason from reports where target_kind = ? and target_id = ? and resolved_at is null order by reason', a.p_kind, n)).map((r) => r.reason).join(', ') || null;
    const changed = !!i.hidden !== hide;
    await c.write(
      c.q(`update ${TABLES[a.p_kind]} set hidden = ?, cleared_at = ${hide ? 'null' : NOW} where id = ?`, hide, n),
      c.q(`update reports set resolved_at = ${NOW}, resolved_by = ?, outcome = ? where target_kind = ? and target_id = ? and resolved_at is null`, me.id, hide ? 'upheld' : 'dismissed', a.p_kind, n),
      changed && i.author !== me.id && notify(c, i.author, hide ? 'hidden' : 'restored', a.p_kind, n, i, hide ? why : null),
      log(c, me.id, changed ? (hide ? 'hide' : 'restore') : hide ? 'keep hidden' : 'keep', a.p_kind, n, i.label),
    );
  },
  async mod_dismiss(c, a) {
    const me = c.mod(), n = id(a.p_id);
    if (!Object.hasOwn(TABLES, a.p_kind)) throw bad('unknown item');
    await c.batch(c.q(`update reports set resolved_at = ${NOW}, resolved_by = ?, outcome = 'dismissed' where target_kind = ? and target_id = ? and resolved_at is null`, me.id, a.p_kind, n), log(c, me.id, 'dismiss', a.p_kind, n, null));
  },
  async mod_ban(c, a) {
    const me = c.mod(), ban = a.p_banned === true, p = await c.one("select id, handle from profiles where handle = ? and role = 'member'", str(a.p_handle));
    if (!p) throw bad('no member with that handle (moderators cannot be suspended here)');
    await c.write(c.q('update profiles set banned = ? where id = ?', ban, p.id), log(c, me.id, ban ? 'suspend' : 'lift suspension', null, null, p.handle));
  },
  async admin_set_role(c, a) {
    const me = c.member();
    if (me.role !== 'admin') throw new Fail('MM_FORBIDDEN', 'admins only');
    if (!['member', 'mod', 'admin'].includes(a.p_role)) throw bad('unknown role');
    const t = await c.one("select id, handle, role, (select count(*) from profiles where role = 'admin') as admins from profiles where handle = ?", str(a.p_handle));
    if (!t) throw bad('no member with that handle');
    if (t.role === 'admin' && a.p_role !== 'admin' && t.admins === 1) throw bad('make someone else an admin first');
    await c.write(c.q('update profiles set role = ? where id = ?', a.p_role, t.id), log(c, me.id, `role: ${a.p_role}`, null, null, t.handle));
  },
  async mod_history(c) {
    c.mod();
    return c.all('select l.id, p.handle as "by", l.action, l.target_kind as kind, l.target_id as target, l.detail, l.created_at as at from mod_log l left join profiles p on p.id = l.mod_id order by l.id desc limit 60');
  },

  // ── Inbox: problems with the site, and appeals ─────────────────────────────────────────────
  async send_feedback(c, a) {
    const msg = clean(a.p_message), page = cut(clean(a.p_page), 300);
    if (a.p_kind !== 'problem' && a.p_kind !== 'appeal') throw bad('unknown kind of message');
    if (a.p_kind === 'appeal') c.signedIn(); // open to suspended members too, so they can ask for a review
    if (!msg || size(msg) < 5) throw bad('write a few words about it');
    const save = c.q('insert into feedback (user_id, kind, page, message) values (?, ?, ?, ?)', c.uid, a.p_kind, page, cut(msg, 2000));
    if (c.uid) { await c.batch(c.take('feedback', 5), save); return; }
    try { await c.batch(total(c, 'feedback', 60), save); } catch (e: any) {
      if (/MM_TOTAL/.test(e?.message)) throw new Fail('MM_LIMIT', 'the inbox is full for today. Try again tomorrow, or sign in and send it.');
      throw e;
    }
  },
  async mod_inbox(c) {
    c.mod();
    const rows = await c.all('select f.id, f.kind, f.page, f.message, p.handle as "by", p.banned, f.created_at as at from feedback f left join profiles p on p.id = f.user_id where f.resolved_at is null order by f.id desc limit 100');
    return rows.map((r) => ({ ...r, banned: r.banned === null ? null : !!r.banned }));
  },
  async mod_inbox_done(c, a) { const me = c.mod(); await c.q(`update feedback set resolved_at = ${NOW}, resolved_by = ? where id = ? and resolved_at is null`, me.id, id(a.p_id)).run(); },

  // ── Error log ──────────────────────────────────────────────────────────────────────────────
  async log_error(c, a) {
    const msg = cut(clean(a.p_message), 300), page = String(a.p_page ?? '').split('?')[0].slice(0, 120);
    if (!msg) return;
    try {
      await c.batch(total(c, 'errors', 500), c.q(`insert into errors (fp, message, page) values (?, ?, ?) on conflict (fp) do update set n = n + 1, last_at = ${NOW}`, await sha256(`${msg}|${page}`), msg, page));
    } catch (e: any) { if (!/MM_TOTAL/.test(e?.message)) throw e; } // enough for today
  },
  async mod_errors(c) { c.mod(); return c.all('select message, page, n, first_at, last_at from errors order by last_at desc limit 30'); },

  // ── The AI assistant: the website's server calls these for the student who is asking ───────
  async ai_take_quota(c) {
    c.member();
    const s = await c.one('select ai_daily_per_user as each, ai_daily_total as everyone from settings');
    try {
      const [, mine] = await c.batch(total(c, 'ai', s.everyone), c.take('ai', s.each));
      return { left: s.each - mine.results[0].n };
    } catch (e: any) {
      if (/MM_TOTAL/.test(e?.message)) throw new Fail('MM_LIMIT', 'the assistant has answered all the questions it can today. Try again tomorrow.');
      throw e;
    }
  },
  // Gives a question back when no answer came. The server calls it as the student, so it is capped at five a day.
  async ai_refund(c) {
    const me = c.member();
    const s = await c.one(`select ai_daily_per_user as each, (select n from quotas where user_id = ?1 and bucket = 'ai' and day = ${TODAY}) as used, (select n from quotas where user_id = ?1 and bucket = 'ai_refund' and day = ${TODAY}) as back from settings`, me.id);
    let used = s.used ?? 0;
    if (used > 0 && (s.back ?? 0) < 5) {
      const [, r] = await c.batch(
        c.take('ai_refund', 5),
        c.q(`update quotas set n = max(n - 1, 0) where user_id = ? and bucket = 'ai' and day = ${TODAY} returning n`, me.id),
        c.q(`update totals set n = max(n - 1, 0) where bucket = 'ai' and day = ${TODAY}`),
      );
      used = r.results[0].n;
    }
    return { left: Math.max(s.each - used, 0) };
  },

  async heartbeat(c) {
    const r = await c.one('select (select count(*) from courses) as courses, (select count(*) from minors) as minors');
    return { ok: true, at: new Date().toISOString(), ...r };
  },
};

const total = (c: Ctx, bucket: string, lim: number) =>
  c.q('insert into totals (bucket, lim) values (?, ?) on conflict (bucket, day) do update set n = n + 1, lim = excluded.lim returning n', bucket, lim);

/** Once a day: throw away what the privacy page says isn't kept. */
export const tidy = (c: Ctx) => c.batch(
  c.q(`delete from sessions where expires_at < ${NOW}`),
  c.q("delete from quotas where day < date('now', '+330 minutes', '-2 days')"),
  c.q("delete from totals where day < date('now', '+330 minutes', '-30 days')"),
  c.q(`delete from former where banned = 0 and left_at < ${ago('2 days')}`),
  c.q(`delete from notices where seen_at < ${ago('120 days')}`),
  c.q(`delete from mod_log where created_at < ${ago('180 days')}`),
  c.q(`delete from feedback where resolved_at < ${ago('180 days')}`),
  c.q(`delete from errors where last_at < ${ago('30 days')}`),
  c.q(`delete from cached where at < ${ago('1 day')}`),
);
