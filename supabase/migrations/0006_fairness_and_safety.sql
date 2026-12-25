-- Fair points, bans that hold, deletions that keep other people's answers, notifications,
-- a sturdier moderation flow, and an inbox for problem reports.

-- ── Settings ─────────────────────────────────────────────────────────────────────────────────
alter table mm.settings
  add column min_ratings int not null default 5,
  add column secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text);

-- ── Posts that outlive their author ──────────────────────────────────────────────────────────
-- When a question is deleted but other people answered it, its text and author go and their answers stay.
alter table mm.posts alter column author_id drop not null;
alter table mm.posts
  add column deleted_at timestamptz,
  add column answer_count int not null default 0, -- visible replies from people other than the author
  add column cleared_at timestamptz;              -- a moderator looked at it and kept it
alter table mm.replies add column cleared_at timestamptz;
alter table mm.reviews add column cleared_at timestamptz;
alter table mm.resources add column cleared_at timestamptz;

-- ── Daily counters ───────────────────────────────────────────────────────────────────────────
-- Personal counters now belong to a profile and go with it. Site-wide counters live on their own.
create table mm.totals (
  bucket text not null,
  day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  n int not null default 1,
  primary key (bucket, day)
);
delete from mm.quotas q where not exists (select 1 from mm.profiles p where p.id = q.user_id);
alter table mm.quotas add constraint quotas_user_fk foreign key (user_id) references mm.profiles(id) on delete cascade;

-- What is kept when someone leaves: a one-way fingerprint of their address, never the address. It is there
-- so that deleting an account and joining again can't lift a suspension or reset the day's limits.
-- Rows for people who weren't suspended are cleared after two days.
create table mm.former (
  fp text primary key,
  banned boolean not null,
  quotas jsonb not null default '{}'::jsonb,
  day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  left_at timestamptz not null default now()
);

-- ── Notices, moderation log, inbox ───────────────────────────────────────────────────────────
create table mm.notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references mm.profiles(id) on delete cascade,
  kind text not null check (kind in ('reply', 'accepted', 'hidden', 'restored', 'removed')),
  target_kind text check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id bigint,
  post_id bigint references mm.posts(id) on delete cascade,
  reply_id bigint references mm.replies(id) on delete cascade,
  label text,
  reason text,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index notices_user on mm.notices (user_id, created_at desc);
create index notices_post on mm.notices (post_id);
create index notices_reply on mm.notices (reply_id);

create table mm.mod_log (
  id bigint generated always as identity primary key,
  mod_id uuid references mm.profiles(id) on delete set null,
  action text not null,
  target_kind text,
  target_id bigint,
  detail text,
  created_at timestamptz not null default now()
);
create index mod_log_mod on mm.mod_log (mod_id);

create table mm.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references mm.profiles(id) on delete set null,
  kind text not null check (kind in ('problem', 'appeal')),
  page text check (char_length(page) <= 300),
  message text not null check (char_length(message) between 5 and 2000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references mm.profiles(id) on delete set null
);
create index feedback_user on mm.feedback (user_id);
create index feedback_resolver on mm.feedback (resolved_by);

-- Script errors from visitors' browsers and the assistant, counted per message and page. No account, no query string.
create table mm.errors (
  fp text primary key,
  message text not null,
  page text,
  n int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);

alter table mm.reports add column outcome text check (outcome in ('upheld', 'dismissed'));

-- Foreign keys the performance advisor asked for.
create index posts_accepted on mm.posts (accepted_reply_id);
create index reports_resolver on mm.reports (resolved_by);
create index resources_author on mm.resources (author_id);

do $$ declare t text; begin
  foreach t in array array['totals', 'former', 'notices', 'mod_log', 'feedback', 'errors'] loop
    execute format('alter table mm.%I enable row level security', t);
    execute format('revoke all on mm.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ── Joining and leaving ──────────────────────────────────────────────────────────────────────
create function mm.fingerprint(p_email text) returns text language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(s.secret || ':' || lower(btrim(p_email)), 'UTF8')), 'hex') from mm.settings s
$$;

-- MinorMap signs people in with Google only, so an email-and-password sign-up is somebody going round it.
create or replace function mm.check_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare dom text := lower(split_part(coalesce(new.email, ''), '@', 2)); ok text[];
begin
  if tg_op = 'INSERT' and coalesce(new.raw_app_meta_data->>'provider', '') in ('email', 'phone') then
    raise exception 'MM_PROVIDER: sign in with Google instead';
  end if;
  select allowed_domains into ok from mm.settings;
  if new.email is null or not (dom = any (ok)) then
    raise exception 'MM_DOMAIN: MinorMap is only open to % accounts', array_to_string(ok, ', ');
  end if;
  return new;
end $$;

create or replace function mm.on_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare m text[] := regexp_match(lower(split_part(new.email, '@', 1)), '^([fhp])(\d{4})'); f mm.former;
begin
  delete from mm.former where fp = mm.fingerprint(new.email) returning * into f;
  insert into mm.profiles (id, handle, batch, degree, banned)
  values (new.id, mm.gen_handle(),
          case when m is not null and m[2]::int between 1964 and 2100 then m[2]::smallint end,
          m[1], coalesce(f.banned, false));
  if f.day = (now() at time zone 'Asia/Kolkata')::date then
    insert into mm.quotas (user_id, bucket, n) select new.id, k, v::int from jsonb_each_text(f.quotas) e(k, v);
  end if;
  return new;
end $$;

-- Takes a post's words and author away and leaves the thread for the people who replied.
create function mm.blank_post(p_id bigint, p_hide boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from mm.votes where target_kind = 'post' and target_id = p_id;
  delete from mm.reports where target_kind = 'post' and target_id = p_id;
  update mm.posts set title = 'Deleted ' || kind, body = 'Deleted.', url = null, author_id = null, anonymous = true, score = 0,
    deleted_at = now(), edited_at = null, hidden = hidden or p_hide where id = p_id;
end $$;

create function mm.on_leave() returns trigger language plpgsql security definer set search_path = '' as $$
declare b boolean; q jsonb; today date := (now() at time zone 'Asia/Kolkata')::date; r record;
begin
  select banned into b from mm.profiles where id = old.id;
  if not found then return old; end if;
  select coalesce(jsonb_object_agg(bucket, n), '{}'::jsonb) into q from mm.quotas where user_id = old.id and day = today;
  if old.email is not null and (b or q <> '{}'::jsonb) then
    insert into mm.former (fp, banned, quotas) values (mm.fingerprint(old.email), b, q)
    on conflict (fp) do update set banned = excluded.banned, quotas = excluded.quotas, day = excluded.day, left_at = now();
  end if;
  for r in select p.id from mm.posts p where p.author_id = old.id
             and exists (select 1 from mm.replies y where y.post_id = p.id and y.author_id <> old.id) loop
    perform mm.blank_post(r.id, false);
  end loop;
  return old;
end $$;
create trigger minormap_on_leave before delete on auth.users for each row execute function mm.on_leave();

-- ── Reply counts that mean something ─────────────────────────────────────────────────────────
-- reply_count: replies people can see. answer_count: the ones that aren't the author talking to themselves.
create function mm.recount(p_post bigint) returns void language sql security definer set search_path = '' as $$
  update mm.posts p set
    reply_count = (select count(*) from mm.replies r where r.post_id = p.id and not r.hidden),
    answer_count = (select count(*) from mm.replies r where r.post_id = p.id and not r.hidden and r.author_id is distinct from p.author_id)
  where p.id = p_post
$$;
create or replace function mm.on_reply() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform mm.recount(old.post_id);
    -- A deleted question whose last answer goes has nothing left to keep.
    delete from mm.posts p where p.id = old.post_id and p.deleted_at is not null and not exists (select 1 from mm.replies r where r.post_id = p.id);
  else
    perform mm.recount(new.post_id);
    if tg_op = 'INSERT' then update mm.posts set last_activity_at = now() where id = new.post_id; end if;
  end if;
  return null;
end $$;
drop trigger replies_count on mm.replies;
create trigger replies_count after insert or delete or update of hidden on mm.replies for each row execute function mm.on_reply();
select mm.recount(id) from mm.posts;

create function mm.answered(p mm.posts) returns boolean language sql stable security definer set search_path = '' as $$
  select p.answer_count > 0 or exists (select 1 from mm.replies r where r.id = p.accepted_reply_id and not r.hidden)
$$;

-- ── Notices ──────────────────────────────────────────────────────────────────────────────────
create function mm.notify(p_user uuid, p_kind text, p_tkind text, p_tid bigint, p_post bigint, p_reply bigint, p_label text, p_reason text)
returns void language sql security definer set search_path = '' as $$
  insert into mm.notices (user_id, kind, target_kind, target_id, post_id, reply_id, label, reason)
  select p_user, p_kind, p_tkind, p_tid, p_post, p_reply, left(p_label, 160), left(p_reason, 200)
  where p_user is not null and exists (select 1 from mm.profiles where id = p_user)
$$;

-- Who wrote something, which thread it is in, and what to call it when telling them about it.
create function mm.item(p_kind text, p_id bigint, out author uuid, out post bigint, out reply bigint, out label text, out hidden boolean, out score int, out cleared timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  case p_kind
    when 'post' then select x.author_id, x.id, null, x.title, x.hidden, x.score, x.cleared_at into author, post, reply, label, hidden, score, cleared from mm.posts x where x.id = p_id;
    when 'reply' then select x.author_id, x.post_id, x.id, p.title, x.hidden, x.score, x.cleared_at into author, post, reply, label, hidden, score, cleared from mm.replies x join mm.posts p on p.id = x.post_id where x.id = p_id;
    when 'review' then select x.author_id, null, null, coalesce(m.name, x.target_id), x.hidden, x.score, x.cleared_at into author, post, reply, label, hidden, score, cleared from mm.reviews x left join mm.minors m on x.target_kind = 'minor' and m.id = x.target_id where x.id = p_id;
    when 'resource' then select x.author_id, null, null, x.title, x.hidden, x.score, x.cleared_at into author, post, reply, label, hidden, score, cleared from mm.resources x where x.id = p_id;
    else raise exception 'MM_INPUT: unknown item' using errcode = '22023';
  end case;
  if hidden is null then raise exception 'MM_INPUT: that item is gone' using errcode = '22023'; end if;
end $$;

create function mm.set_hidden(p_kind text, p_id bigint, p_hidden boolean, p_cleared timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  execute format('update mm.%I set hidden = $2, cleared_at = $3 where id = $1',
    case p_kind when 'post' then 'posts' when 'reply' then 'replies' when 'review' then 'reviews' else 'resources' end)
    using p_id, p_hidden, p_cleared;
end $$;

create function mm.log(p_mod uuid, p_action text, p_kind text, p_id bigint, p_detail text) returns void
language sql security definer set search_path = '' as $$
  insert into mm.mod_log (mod_id, action, target_kind, target_id, detail) values (p_mod, p_action, p_kind, p_id, left(p_detail, 300))
$$;

create function public.my_notices() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'MM_AUTH: sign in first' using errcode = '28000'; end if;
  return jsonb_build_object(
    'unread', (select count(*) from mm.notices where user_id = uid and seen_at is null),
    'items', (select coalesce(jsonb_agg(x order by (x->>'id')::bigint desc), '[]'::jsonb) from (
      select jsonb_build_object('id', n.id, 'kind', n.kind, 'target_kind', n.target_kind, 'target_id', n.target_id,
        'post_id', n.post_id, 'reply_id', n.reply_id, 'label', coalesce(p.title, n.label), 'reason', n.reason,
        'body', case when n.kind = 'reply' then left(r.body, 200) end,
        'author', case when n.kind = 'reply' then mm.author(r.author_id, r.anonymous) end,
        'seen', n.seen_at is not null, 'created_at', n.created_at) x
      from mm.notices n left join mm.posts p on p.id = n.post_id left join mm.replies r on r.id = n.reply_id
      where n.user_id = uid and not (n.kind = 'reply' and coalesce(r.hidden, false)) order by n.id desc limit 40) s));
end $$;

-- What you've written. Suspended members can still see (and delete) their own things.
create or replace function public.my_activity() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'MM_AUTH: sign in first' using errcode = '28000'; end if;
  return jsonb_build_object(
    'posts', (select coalesce(jsonb_agg(mm.post_json(p, uid, false) order by p.last_activity_at desc), '[]'::jsonb) from mm.posts p where p.author_id = uid),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', target_kind, 'target', target_id, 'recommend', recommend, 'created_at', created_at)), '[]'::jsonb) from mm.reviews where author_id = uid),
    'resources', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'course', course_code, 'title', title, 'url', url)), '[]'::jsonb) from mm.resources where author_id = uid));
end $$;

create function public.mark_notices_seen() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'MM_AUTH: sign in first' using errcode = '28000'; end if;
  update mm.notices set seen_at = now() where user_id = auth.uid() and seen_at is null;
end $$;

-- ── Reading ──────────────────────────────────────────────────────────────────────────────────
create or replace function public.community_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allowed_domains', s.allowed_domains,
    'ai_daily_per_user', s.ai_daily_per_user,
    'members', (select count(*) from mm.profiles),
    'posts', (select count(*) from mm.posts where not hidden and deleted_at is null),
    'questions', (select count(*) from mm.posts where kind = 'question' and not hidden and deleted_at is null),
    'answered', (select count(*) from mm.posts p where kind = 'question' and not hidden and deleted_at is null and mm.answered(p)),
    'replies', (select count(*) from mm.replies where not hidden),
    'reviews', (select count(*) from mm.reviews where not hidden),
    'resources', (select count(*) from mm.resources where not hidden))
  from mm.settings s
$$;

create or replace function public.me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r jsonb;
begin
  if uid is null then return null; end if;
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'batch', p.batch, 'degree', p.degree, 'branch', p.branch,
    'bio', p.bio, 'show_batch', p.show_batch, 'role', p.role, 'banned', p.banned, 'created_at', p.created_at,
    'email', (select email from auth.users where id = uid),
    'unread', (select count(*) from mm.notices n where n.user_id = uid and n.seen_at is null),
    'queue', case when p.role in ('mod', 'admin') then
      (select count(distinct (target_kind, target_id)) from mm.reports where resolved_at is null)
      + (select count(*) from mm.feedback where resolved_at is null) else 0 end)
  into r from mm.profiles p where p.id = uid;
  return r;
end $$;

create or replace function mm.post_json(p mm.posts, uid uuid, full_body boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'title', p.title,
    'body', case when full_body then p.body else left(p.body, 240) end,
    'minor_id', p.minor_id, 'course_code', p.course_code, 'url', p.url,
    'author', mm.author(p.author_id, p.anonymous), 'anonymous', p.anonymous, 'deleted', p.deleted_at is not null,
    'score', p.score, 'reply_count', p.reply_count, 'accepted_reply_id', p.accepted_reply_id,
    'hidden', p.hidden, 'created_at', p.created_at, 'edited_at', p.edited_at, 'last_activity_at', p.last_activity_at,
    'mine', coalesce(p.author_id = uid, false),
    'voted', uid is not null and exists (select 1 from mm.votes v where v.user_id = uid and v.target_kind = 'post' and v.target_id = p.id))
$$;

create or replace function public.list_posts(p_kind text default null, p_minor text default null, p_course text default null,
  p_q text default null, p_sort text default 'active', p_author text default null, p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); mod boolean := mm.is_mod(auth.uid()); q tsquery; lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  aid uuid; items jsonb; total int;
begin
  if mm.clean(p_q) is not null then q := websearch_to_tsquery('english', left(p_q, 200)); end if;
  if p_author is not null then select id into aid from mm.profiles where lower(handle) = lower(p_author); if aid is null then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if; end if;
  with f as (
    select p.* from mm.posts p
    where p.deleted_at is null
      and (p_kind is null or p.kind = p_kind)
      and (p_minor is null or p.minor_id = p_minor)
      and (p_course is null or p.course_code = p_course)
      and (q is null or p.fts @@ q)
      and (aid is null or (p.author_id = aid and not p.anonymous))
      and (not p.hidden or mod or p.author_id = uid)
      and (p_sort is distinct from 'unanswered' or (p.kind = 'question' and not mm.answered(p)))
  ), ranked as (
    select f.id, row_number() over (order by
      case when p_sort = 'top' then f.score end desc nulls last,
      case when p_sort in ('new', 'unanswered') then f.created_at end desc nulls last,
      case when q is not null and p_sort = 'relevance' then ts_rank(f.fts, q) end desc nulls last,
      f.last_activity_at desc, f.id desc) as rn
    from f
  ), page as (
    select * from ranked order by rn limit lim offset greatest(coalesce(p_offset, 0), 0)
  )
  select coalesce((select jsonb_agg(mm.post_json(p, uid, false) order by page.rn) from page join mm.posts p on p.id = page.id), '[]'::jsonb),
         (select count(*) from f)
  into items, total;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.get_thread(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); mod boolean := mm.is_mod(auth.uid()); p mm.posts; reps jsonb;
begin
  select * into p from mm.posts where id = p_id;
  if not found or (p.hidden and not mod and p.author_id is distinct from uid) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'body', r.body, 'author', mm.author(r.author_id, r.anonymous), 'anonymous', r.anonymous,
      'is_op', coalesce(r.author_id = p.author_id and r.anonymous = p.anonymous, false),
      'score', r.score, 'hidden', r.hidden, 'created_at', r.created_at, 'edited_at', r.edited_at,
      'accepted', coalesce(r.id = p.accepted_reply_id, false), 'mine', uid is not null and r.author_id = uid,
      'voted', uid is not null and exists (select 1 from mm.votes v where v.user_id = uid and v.target_kind = 'reply' and v.target_id = r.id))
    order by (r.id = p.accepted_reply_id) desc nulls last, r.score desc, r.created_at), '[]'::jsonb)
  into reps from mm.replies r
  where r.post_id = p.id and (not r.hidden or mod or r.author_id = uid);
  return jsonb_build_object('post', mm.post_json(p, uid, true), 'replies', reps, 'can_moderate', mod);
end $$;

create or replace function public.related_posts(p_minor text default null, p_course text default null, p_limit int default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(mm.post_json(p, auth.uid(), false) order by p.last_activity_at desc), '[]'::jsonb)
  from mm.posts p
  where p.id in (select id from mm.posts where not hidden and deleted_at is null
                   and ((p_minor is not null and minor_id = p_minor) or (p_course is not null and course_code = p_course))
                 order by last_activity_at desc limit least(greatest(coalesce(p_limit, 5), 1), 20))
$$;

-- Averages stay back until enough people have rated: until then only the count goes out.
create or replace function public.review_stats(p_kind text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(target_id, s), '{}'::jsonb) from (
    select r.target_id, case when count(*) < (select min_ratings from mm.settings) then jsonb_build_object('n', count(*)) else jsonb_build_object(
      'n', count(*),
      'difficulty', round(avg(r.difficulty), 2), 'workload', round(avg(r.workload), 2),
      'grading', round(avg(r.grading), 2), 'usefulness', round(avg(r.usefulness), 2),
      'recommend', round(avg(case when r.recommend then 1 else 0 end), 3),
      'terms', (select jsonb_object_agg(t.term, t.c) from (select term, count(*) c from mm.reviews x
                 where x.target_kind = p_kind and x.target_id = r.target_id and x.term is not null and not x.hidden group by term) t)) end s
    from mm.reviews r where r.target_kind = p_kind and not r.hidden group by r.target_id) q
$$;

-- Only written reviews are listed. A rating with no words counts towards the average and nothing else.
create or replace function public.list_reviews(p_kind text, p_target text, p_sort text default 'helpful', p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); mod boolean := mm.is_mod(auth.uid()); items jsonb; mine jsonb;
begin
  select coalesce(jsonb_agg(x.j), '[]'::jsonb) into items from (
    select jsonb_build_object('id', r.id, 'term', r.term, 'difficulty', r.difficulty, 'workload', r.workload,
      'grading', r.grading, 'usefulness', r.usefulness, 'recommend', r.recommend, 'body', r.body,
      'author', mm.author(r.author_id, r.anonymous), 'anonymous', r.anonymous, 'score', r.score, 'hidden', r.hidden,
      'created_at', r.created_at, 'updated_at', r.updated_at, 'mine', uid is not null and r.author_id = uid,
      'voted', uid is not null and exists (select 1 from mm.votes v where v.user_id = uid and v.target_kind = 'review' and v.target_id = r.id)) j
    from mm.reviews r
    where r.target_kind = p_kind and r.target_id = p_target and r.body is not null and (not r.hidden or mod or r.author_id = uid)
    order by case when p_sort = 'new' then r.created_at end desc nulls last, r.score desc, r.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0)) x;
  if uid is not null then
    select to_jsonb(r) - 'author_id' - 'cleared_at' into mine from mm.reviews r where r.author_id = uid and r.target_kind = p_kind and r.target_id = p_target;
  end if;
  return jsonb_build_object('items', items, 'mine', mine, 'can_moderate', mod);
end $$;

-- ── Writing ──────────────────────────────────────────────────────────────────────────────────
create or replace function public.edit_post(p_id bigint, p_title text, p_body text, p_url text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  update mm.posts set title = mm.clean(p_title), body = mm.clean(p_body), url = mm.clean(p_url), edited_at = now(), cleared_at = null
  where id = p_id and author_id = uid;
  if not found then raise exception 'MM_FORBIDDEN: you can only edit your own posts' using errcode = '42501'; end if;
end $$;

create or replace function public.edit_reply(p_id bigint, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  update mm.replies set body = mm.clean(p_body), edited_at = now(), cleared_at = null where id = p_id and author_id = uid;
  if not found then raise exception 'MM_FORBIDDEN: you can only edit your own replies' using errcode = '42501'; end if;
end $$;

create or replace function public.delete_post(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); p mm.posts; own boolean;
begin
  select * into p from mm.posts where id = p_id;
  own := coalesce(p.author_id = uid, false);
  if p.id is null or not (own or mm.is_mod(uid)) then raise exception 'MM_FORBIDDEN: you can only delete your own posts' using errcode = '42501'; end if;
  if not own then
    perform mm.log(uid, 'delete', 'post', p.id, p.title);
    perform mm.notify(p.author_id, 'removed', 'post', p.id, null, null, p.title, null);
  end if;
  if exists (select 1 from mm.replies r where r.post_id = p.id and r.author_id is distinct from p.author_id) then
    perform mm.blank_post(p.id, not own); -- a moderator's delete also takes the thread out of sight
  else
    delete from mm.posts where id = p.id;
  end if;
end $$;

create or replace function public.create_reply(p_post bigint, p_body text, p_anonymous boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); new_id bigint; p mm.posts;
begin
  perform mm.take(uid, 'reply', 40);
  select * into p from mm.posts where id = p_post and not hidden and deleted_at is null;
  if not found then raise exception 'MM_INPUT: that thread is gone' using errcode = '22023'; end if;
  insert into mm.replies (post_id, author_id, body, anonymous) values (p_post, uid, mm.clean(p_body), coalesce(p_anonymous, false))
  returning id into new_id;
  if p.author_id is distinct from uid then
    perform mm.notify(p.author_id, 'reply', 'reply', new_id, p.id, new_id, p.title, null);
  else -- the author came back, so tell the people who answered
    perform mm.notify(a.author_id, 'reply', 'reply', new_id, p.id, new_id, p.title, null)
      from (select r.author_id from mm.replies r where r.post_id = p.id and r.author_id <> uid and not r.hidden group by r.author_id order by max(r.created_at) desc limit 20) a;
  end if;
  return new_id;
end $$;

create or replace function public.delete_reply(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); r mm.replies;
begin
  select * into r from mm.replies where id = p_id;
  if r.id is null or not (r.author_id = uid or mm.is_mod(uid)) then raise exception 'MM_FORBIDDEN: you can only delete your own replies' using errcode = '42501'; end if;
  if r.author_id <> uid then
    perform mm.log(uid, 'delete', 'reply', r.id, left(r.body, 200));
    perform mm.notify(r.author_id, 'removed', 'reply', r.id, r.post_id, null, (select title from mm.posts where id = r.post_id), null);
  end if;
  delete from mm.replies where id = r.id;
end $$;

create or replace function public.accept_reply(p_post bigint, p_reply bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); who uuid;
begin
  if p_reply is not null then
    select author_id into who from mm.replies where id = p_reply and post_id = p_post and not hidden;
    if not found then raise exception 'MM_INPUT: that reply is not on this question' using errcode = '22023'; end if;
  end if;
  update mm.posts set accepted_reply_id = p_reply where id = p_post and author_id = uid and kind = 'question';
  if not found then raise exception 'MM_FORBIDDEN: only the person who asked can mark an answer' using errcode = '42501'; end if;
  delete from mm.notices where post_id = p_post and kind = 'accepted';
  if who is distinct from uid then
    perform mm.notify(who, 'accepted', 'reply', p_reply, p_post, p_reply, (select title from mm.posts where id = p_post), null);
  end if;
end $$;

create or replace function public.delete_review(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); i record;
begin
  select * into i from mm.item('review', p_id);
  if not (i.author = uid or mm.is_mod(uid)) then raise exception 'MM_FORBIDDEN: you can only delete your own review' using errcode = '42501'; end if;
  if i.author <> uid then
    perform mm.log(uid, 'delete', 'review', p_id, i.label);
    perform mm.notify(i.author, 'removed', 'review', p_id, null, null, i.label, null);
  end if;
  delete from mm.reviews where id = p_id;
end $$;

create or replace function public.delete_resource(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); i record;
begin
  select * into i from mm.item('resource', p_id);
  if not (i.author = uid or mm.is_mod(uid)) then raise exception 'MM_FORBIDDEN: you can only remove links you added' using errcode = '42501'; end if;
  if i.author <> uid then
    perform mm.log(uid, 'delete', 'resource', p_id, i.label);
    perform mm.notify(i.author, 'removed', 'resource', p_id, null, null, i.label, null);
  end if;
  delete from mm.resources where id = p_id;
end $$;

-- A new version of a review is looked at afresh.
create function mm.on_review_edit() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.body is distinct from old.body then new.cleared_at := null; end if;
  return new;
end $$;
create trigger reviews_edit before update of body on mm.reviews for each row execute function mm.on_review_edit();

-- ── Reports ──────────────────────────────────────────────────────────────────────────────────
-- Enough separate reports hide something until a moderator looks. To make that hard to use as a weapon:
-- accounts under a day old don't count, nor do people whose reports keep being turned down; things others
-- marked helpful need more reports; and what a moderator has kept stays up until it is edited.
create or replace function public.report(p_kind text, p_id bigint, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); n int; i record; why text;
begin
  perform mm.take(uid, 'report', 30);
  select * into i from mm.item(p_kind, p_id);
  if i.author = uid then raise exception 'MM_INPUT: that is yours, so you can edit or delete it instead' using errcode = '22023'; end if;
  insert into mm.reports as r (reporter_id, target_kind, target_id, reason, note) values (uid, p_kind, p_id, p_reason, left(mm.clean(p_note), 500))
  on conflict (reporter_id, target_kind, target_id) do update
    set reason = excluded.reason, note = excluded.note, created_at = now(), resolved_at = null, resolved_by = null, outcome = null
    where r.resolved_at is not null;
  if i.hidden or i.cleared is not null then return; end if;
  select count(*), string_agg(distinct x.reason, ', ') into n, why
  from mm.reports x join mm.profiles p on p.id = x.reporter_id
  where x.target_kind = p_kind and x.target_id = p_id and x.resolved_at is null
    and p.created_at < now() - interval '1 day' and not p.banned
    and (select count(*) from mm.reports d where d.reporter_id = x.reporter_id and d.outcome = 'dismissed' and d.resolved_at > now() - interval '90 days') < 3;
  if n >= 3 + i.score / 3 then
    perform mm.set_hidden(p_kind, p_id, true, null);
    perform mm.notify(i.author, 'hidden', p_kind, p_id, i.post, i.reply, i.label, why);
    perform mm.log(null, 'auto-hide', p_kind, p_id, why);
  end if;
end $$;

create or replace function public.mod_set_hidden(p_kind text, p_id bigint, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod(); i record; why text;
begin
  select * into i from mm.item(p_kind, p_id);
  select string_agg(distinct reason, ', ') into why from mm.reports where target_kind = p_kind and target_id = p_id and resolved_at is null;
  perform mm.set_hidden(p_kind, p_id, p_hidden, case when p_hidden then null else now() end);
  update mm.reports set resolved_at = now(), resolved_by = uid, outcome = case when p_hidden then 'upheld' else 'dismissed' end
    where target_kind = p_kind and target_id = p_id and resolved_at is null;
  if i.hidden <> p_hidden then
    if i.author is distinct from uid then
      perform mm.notify(i.author, case when p_hidden then 'hidden' else 'restored' end, p_kind, p_id, i.post, i.reply, i.label, case when p_hidden then why end);
    end if;
    perform mm.log(uid, case when p_hidden then 'hide' else 'restore' end, p_kind, p_id, i.label);
  else
    perform mm.log(uid, case when p_hidden then 'keep hidden' else 'keep' end, p_kind, p_id, i.label);
  end if;
end $$;

create or replace function public.mod_dismiss(p_kind text, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod();
begin
  update mm.reports set resolved_at = now(), resolved_by = uid, outcome = 'dismissed' where target_kind = p_kind and target_id = p_id and resolved_at is null;
  perform mm.log(uid, 'dismiss', p_kind, p_id, null);
end $$;

create or replace function public.mod_ban(p_handle text, p_banned boolean) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod(); h text;
begin
  update mm.profiles set banned = p_banned where lower(handle) = lower(p_handle) and role = 'member' returning handle into h;
  if not found then raise exception 'MM_INPUT: no member with that handle (moderators cannot be suspended here)' using errcode = '22023'; end if;
  perform mm.log(uid, case when p_banned then 'suspend' else 'lift suspension' end, null, null, h);
end $$;

create or replace function public.admin_set_role(p_handle text, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); t mm.profiles;
begin
  if not exists (select 1 from mm.profiles where id = uid and role = 'admin') then raise exception 'MM_FORBIDDEN: admins only' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('member', 'mod', 'admin') then raise exception 'MM_INPUT: unknown role' using errcode = '22023'; end if;
  select * into t from mm.profiles where lower(handle) = lower(p_handle);
  if t.id is null then raise exception 'MM_INPUT: no member with that handle' using errcode = '22023'; end if;
  if t.role = 'admin' and p_role <> 'admin' and (select count(*) from mm.profiles where role = 'admin') = 1 then
    raise exception 'MM_INPUT: make someone else an admin first' using errcode = '22023';
  end if;
  update mm.profiles set role = p_role where id = t.id;
  perform mm.log(uid, 'role: ' || p_role, null, null, t.handle);
end $$;

create function public.mod_history() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform mm.require_mod();
  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('id', l.id, 'by', p.handle, 'action', l.action, 'kind', l.target_kind, 'target', l.target_id, 'detail', l.detail, 'at', l.created_at) x
    from mm.mod_log l left join mm.profiles p on p.id = l.mod_id order by l.id desc limit 60) s);
end $$;

-- ── Inbox: problems with the site, and appeals ───────────────────────────────────────────────
create function public.send_feedback(p_kind text, p_message text, p_page text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c int; msg text := mm.clean(p_message);
begin
  if uid is not null and not exists (select 1 from mm.profiles where id = uid) then uid := null; end if;
  if p_kind = 'appeal' and uid is null then raise exception 'MM_AUTH: sign in first' using errcode = '28000'; end if;
  if msg is null or char_length(msg) < 5 then raise exception 'MM_INPUT: write a few words about it' using errcode = '22023'; end if;
  if uid is not null then
    perform mm.take(uid, 'feedback', 5); -- open to suspended members too, so they can ask for a review
  else
    insert into mm.totals (bucket) values ('feedback') on conflict (bucket, day) do update set n = mm.totals.n + 1 returning n into c;
    if c > 60 then raise exception 'MM_LIMIT: the inbox is full for today. Try again tomorrow, or sign in and send it.' using errcode = '53400'; end if;
  end if;
  insert into mm.feedback (user_id, kind, page, message) values (uid, p_kind, left(mm.clean(p_page), 300), left(msg, 2000));
end $$;

create function public.mod_inbox() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform mm.require_mod();
  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('id', f.id, 'kind', f.kind, 'page', f.page, 'message', f.message, 'by', p.handle, 'banned', p.banned, 'at', f.created_at) x
    from mm.feedback f left join mm.profiles p on p.id = f.user_id where f.resolved_at is null order by f.id desc limit 100) s);
end $$;

create function public.mod_inbox_done(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod();
begin
  update mm.feedback set resolved_at = now(), resolved_by = uid where id = p_id and resolved_at is null;
end $$;

-- ── Error log ────────────────────────────────────────────────────────────────────────────────
create function public.log_error(p_message text, p_page text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c int; msg text := left(mm.clean(p_message), 300); pg text := left(split_part(coalesce(p_page, ''), '?', 1), 120);
begin
  if msg is null then return; end if;
  insert into mm.totals (bucket) values ('errors') on conflict (bucket, day) do update set n = mm.totals.n + 1 returning n into c;
  if c > 500 then return; end if;
  insert into mm.errors (fp, message, page) values (encode(sha256(convert_to(msg || '|' || pg, 'UTF8')), 'hex'), msg, pg)
  on conflict (fp) do update set n = mm.errors.n + 1, last_at = now();
end $$;

create function public.mod_errors() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform mm.require_mod();
  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('message', e.message, 'page', e.page, 'n', e.n, 'first_at', e.first_at, 'last_at', e.last_at) x
    from mm.errors e order by e.last_at desc limit 30) s);
end $$;

-- ── Points ───────────────────────────────────────────────────────────────────────────────────
-- 2 for each question you answered (once per question), 10 when the asker marks your answer, 1 for each
-- helpful mark. Nothing you do on your own question counts.
create or replace function mm.points_since(since timestamptz) returns table (uid uuid, points bigint, answers bigint, accepted bigint)
language sql stable security definer set search_path = '' as $$
  with c as (
    select author_id, score, 0 as ans, 0 as acc from mm.posts where not anonymous and not hidden and author_id is not null and created_at >= since
    union all
    select r.author_id, sum(r.score)::int,
        case when p.kind = 'question' and r.author_id is distinct from p.author_id then 1 else 0 end,
        case when r.author_id is distinct from p.author_id and bool_or(p.accepted_reply_id = r.id) then 1 else 0 end
      from mm.replies r join mm.posts p on p.id = r.post_id
      where not r.anonymous and not r.hidden and not p.hidden and r.created_at >= since
      group by r.author_id, p.id
    union all
    select author_id, score, 0, 0 from mm.reviews where not anonymous and not hidden and created_at >= since
    union all
    select author_id, score, 0, 0 from mm.resources where not hidden and created_at >= since
  )
  select author_id, sum(score) + sum(ans) * 2 + sum(acc) * 10, sum(ans), sum(acc) from c group by author_id
$$;

-- ── The AI assistant ─────────────────────────────────────────────────────────────────────────
create or replace function public.ai_take_quota() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); s mm.settings; c int;
begin
  select * into s from mm.settings;
  insert into mm.totals (bucket) values ('ai') on conflict (bucket, day) do update set n = mm.totals.n + 1 returning n into c;
  if c > s.ai_daily_total then raise exception 'MM_LIMIT: the assistant has answered all the questions it can today. Try again tomorrow.' using errcode = '53400'; end if;
  perform mm.take(uid, 'ai', s.ai_daily_per_user);
  return jsonb_build_object('left', s.ai_daily_per_user - (select n from mm.quotas where user_id = uid and bucket = 'ai' and day = (now() at time zone 'Asia/Kolkata')::date));
end $$;

-- Gives a question back when no answer came. The server calls it as the student, so it is capped at five a day.
create function public.ai_refund() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); s mm.settings; today date := (now() at time zone 'Asia/Kolkata')::date; used int; back int;
begin
  select * into s from mm.settings;
  select n into used from mm.quotas where user_id = uid and bucket = 'ai' and day = today for update;
  select n into back from mm.quotas where user_id = uid and bucket = 'ai_refund' and day = today;
  if coalesce(used, 0) > 0 and coalesce(back, 0) < 5 then
    perform mm.take(uid, 'ai_refund', 5);
    update mm.quotas set n = n - 1 where user_id = uid and bucket = 'ai' and day = today returning n into used;
    update mm.totals set n = greatest(n - 1, 0) where bucket = 'ai' and day = today;
  end if;
  return jsonb_build_object('left', greatest(s.ai_daily_per_user - coalesce(used, 0), 0));
end $$;

-- ── Daily tidy-up and proof of life, called by /api/health ───────────────────────────────────
create function public.heartbeat() returns jsonb language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  delete from mm.quotas where day < today - 2;
  delete from mm.totals where day < today - 30;
  delete from mm.former where not banned and left_at < now() - interval '2 days';
  delete from mm.notices where seen_at < now() - interval '120 days';
  delete from mm.mod_log where created_at < now() - interval '180 days';
  delete from mm.feedback where resolved_at < now() - interval '180 days';
  delete from mm.errors where last_at < now() - interval '30 days';
  return jsonb_build_object('ok', true, 'at', now(), 'courses', (select count(*) from mm.courses), 'minors', (select count(*) from mm.minors));
end $$;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema mm from public, anon, authenticated;
do $$ declare f text; begin
  for f in select 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('heartbeat', 'send_feedback', 'log_error') loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  for f in select 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('my_notices', 'mark_notices_seen', 'ai_refund', 'mod_history', 'mod_inbox', 'mod_inbox_done', 'mod_errors') loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
