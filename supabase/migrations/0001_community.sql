-- MinorMap community backend.
--
-- Design: every table lives in the private schema `mm`, which the Supabase Data API does not
-- expose. The browser can only call the functions in `public` below. Each one checks who is
-- calling (auth.uid()), validates input, applies daily limits, and returns JSON in which
-- anonymous authors are masked. Nothing about a person is readable except their chosen handle,
-- and their entry year and degree if they leave "show batch" on.

create schema if not exists mm;
revoke all on schema mm from public, anon, authenticated;

-- ── Settings ─────────────────────────────────────────────────────────────────────────────────
create table mm.settings (
  id boolean primary key default true check (id),
  allowed_domains text[] not null default array['pilani.bits-pilani.ac.in'],
  ai_daily_per_user int not null default 20,
  ai_daily_total int not null default 400
);
insert into mm.settings default values;

-- ── Catalog (seeded from the site's data in 0002_catalog.sql) ───────────────────────────────
create table mm.minors (id text primary key, name text not null, line text not null);
create table mm.courses (code text primary key, title text not null);

-- ── People ──────────────────────────────────────────────────────────────────────────────────
create table mm.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null check (handle ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$'),
  batch smallint check (batch between 1964 and 2100),
  degree text check (degree in ('f', 'h', 'p')),
  branch text check (char_length(branch) <= 40),
  bio text check (char_length(bio) <= 280),
  show_batch boolean not null default true,
  role text not null default 'member' check (role in ('member', 'mod', 'admin')),
  banned boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index profiles_handle_ci on mm.profiles (lower(handle));

-- ── Content ─────────────────────────────────────────────────────────────────────────────────
create table mm.posts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('question', 'discussion', 'showcase', 'story')),
  minor_id text references mm.minors(id),
  course_code text references mm.courses(code),
  title text not null check (char_length(title) between 8 and 160),
  body text not null check (char_length(body) between 1 and 8000),
  url text check (url ~ '^https://[^\s<>"]{3,500}$'),
  author_id uuid not null references mm.profiles(id) on delete cascade,
  anonymous boolean not null default false,
  score int not null default 0,
  reply_count int not null default 0,
  accepted_reply_id bigint,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  last_activity_at timestamptz not null default now(),
  fts tsvector generated always as (to_tsvector('english', title || ' ' || coalesce(course_code, '') || ' ' || body)) stored
);
create index posts_fts on mm.posts using gin (fts);
create index posts_kind_time on mm.posts (kind, last_activity_at desc);
create index posts_minor on mm.posts (minor_id);
create index posts_course on mm.posts (course_code);
create index posts_author on mm.posts (author_id);

create table mm.replies (
  id bigint generated always as identity primary key,
  post_id bigint not null references mm.posts(id) on delete cascade,
  author_id uuid not null references mm.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 6000),
  anonymous boolean not null default false,
  score int not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index replies_post on mm.replies (post_id, created_at);
create index replies_author on mm.replies (author_id);
alter table mm.posts add constraint posts_accepted_fk foreign key (accepted_reply_id) references mm.replies(id) on delete set null;

create table mm.reviews (
  id bigint generated always as identity primary key,
  author_id uuid not null references mm.profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('course', 'minor')),
  target_id text not null,
  term text check (term ~ '^20\d\d-\d\d (Sem 1|Sem 2|Summer)$'),
  difficulty smallint not null check (difficulty between 1 and 5),
  workload smallint not null check (workload between 1 and 5),
  grading smallint check (grading between 1 and 5),
  usefulness smallint check (usefulness between 1 and 5),
  recommend boolean not null,
  body text check (char_length(body) <= 3000),
  anonymous boolean not null default true,
  score int not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (author_id, target_kind, target_id)
);
create index reviews_target on mm.reviews (target_kind, target_id);

create table mm.resources (
  id bigint generated always as identity primary key,
  author_id uuid not null references mm.profiles(id) on delete cascade,
  course_code text not null references mm.courses(code),
  title text not null check (char_length(title) between 3 and 120),
  url text not null check (url ~ '^https://[^\s<>"]{3,500}$'),
  kind text not null check (kind in ('notes', 'pyq', 'slides', 'book', 'video', 'other')),
  score int not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (course_code, url)
);

-- One "helpful" mark per person per item. Scores are kept in step by triggers, so they stay
-- right when an account is deleted and its votes cascade away.
create table mm.votes (
  user_id uuid not null references mm.profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (user_id, target_kind, target_id)
);

create table mm.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references mm.profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id bigint not null,
  reason text not null check (reason in ('spam', 'abuse', 'wrong', 'personal', 'other')),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references mm.profiles(id) on delete set null,
  unique (reporter_id, target_kind, target_id)
);

create table mm.quotas (
  user_id uuid not null,
  bucket text not null,
  day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  n int not null default 1,
  primary key (user_id, bucket, day)
);

-- Belt and braces: RLS on everywhere with no policies, and no grants to API roles.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'mm' loop
    execute format('alter table mm.%I enable row level security', t);
    execute format('revoke all on mm.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ── Internal helpers (schema mm: not callable through the API) ─────────────────────────────
create function mm.handle_words() returns text[][] language sql immutable as $$
  select array[
    array['Amber','Azure','Brisk','Calm','Clever','Cobalt','Coral','Crimson','Daring','Deft','Eager','Fern','Gentle','Golden','Hazel','Indigo','Jade','Keen','Lively','Lunar','Maple','Mellow','Nimble','Olive','Plucky','Quiet','Rapid','Rustic','Saffron','Sage','Solar','Steady','Swift','Teal','Tidy','Vivid','Wise','Zesty','Bold','Bright'],
    array['Kestrel','Otter','Falcon','Lynx','Heron','Ibex','Marten','Osprey','Panda','Quail','Raven','Sparrow','Tiger','Viper','Wombat','Yak','Zebra','Bison','Crane','Dingo','Egret','Finch','Gecko','Hare','Koala','Lemur','Mongoose','Narwhal','Oriole','Puffin','Robin','Swift','Tapir','Urial','Vole','Weasel','Badger','Cheetah','Dolphin','Peacock']
  ]
$$;

create function mm.gen_handle() returns text language plpgsql volatile set search_path = '' as $$
declare w text[][] := mm.handle_words(); h text; i int := 0;
begin
  loop
    h := w[1][1 + floor(random() * 40)::int] || w[2][1 + floor(random() * 40)::int] || (10 + floor(random() * 990)::int)::text;
    exit when not exists (select 1 from mm.profiles where lower(handle) = lower(h));
    i := i + 1;
    if i > 50 then h := 'Member' || floor(random() * 1e9)::bigint::text; exit; end if;
  end loop;
  return h;
end $$;

create function mm.check_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare dom text := lower(split_part(coalesce(new.email, ''), '@', 2)); ok text[];
begin
  select allowed_domains into ok from mm.settings;
  if new.email is null or not (dom = any (ok)) then
    raise exception 'MM_DOMAIN: MinorMap is only open to % accounts', array_to_string(ok, ', ');
  end if;
  return new;
end $$;

create function mm.on_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare m text[] := regexp_match(lower(split_part(new.email, '@', 1)), '^([fhp])(\d{4})');
begin
  insert into mm.profiles (id, handle, batch, degree)
  values (new.id, mm.gen_handle(),
          case when m is not null and m[2]::int between 1964 and 2100 then m[2]::smallint end,
          m[1]);
  return new;
end $$;

create trigger minormap_check_signup before insert or update of email on auth.users
  for each row execute function mm.check_signup();
create trigger minormap_on_signup after insert on auth.users
  for each row execute function mm.on_signup();

-- The caller, or an error the UI can show.
create function mm.caller() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b boolean;
begin
  if uid is null then raise exception 'MM_AUTH: sign in with your BITS account first' using errcode = '28000'; end if;
  select banned into b from mm.profiles where id = uid;
  if not found then raise exception 'MM_AUTH: your profile is missing; sign out and in again' using errcode = '28000'; end if;
  if b then raise exception 'MM_BANNED: this account has been suspended by a moderator' using errcode = '42501'; end if;
  return uid;
end $$;

create function mm.is_mod(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role in ('mod', 'admin') from mm.profiles where id = uid), false)
$$;

-- Daily limits. A failed attempt raises, which rolls back its own increment.
create function mm.take(uid uuid, bucket text, lim int) returns void language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  insert into mm.quotas (user_id, bucket) values (uid, bucket)
  on conflict (user_id, bucket, day) do update set n = mm.quotas.n + 1
  returning n into c;
  if c > lim then raise exception 'MM_LIMIT: daily limit reached (% per day). Try again tomorrow.', lim using errcode = '53400'; end if;
end $$;

create function mm.author(uid uuid, anon boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when anon then null else (
    select jsonb_build_object('handle', p.handle, 'role', p.role,
      'batch', case when p.show_batch then p.batch end,
      'degree', case when p.show_batch then p.degree end)
    from mm.profiles p where p.id = uid) end
$$;

create function mm.clean(t text) returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(coalesce(t, ''), E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g')), '')
$$;

-- ── Triggers keeping counts right ───────────────────────────────────────────────────────────
create function mm.on_reply() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update mm.posts set reply_count = reply_count + 1, last_activity_at = now() where id = new.post_id;
  else
    update mm.posts set reply_count = greatest(reply_count - 1, 0) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger replies_count after insert or delete on mm.replies for each row execute function mm.on_reply();

create function mm.on_vote() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record := coalesce(new, old); d int := case when tg_op = 'INSERT' then 1 else -1 end;
begin
  case r.target_kind
    when 'post' then update mm.posts set score = score + d where id = r.target_id;
    when 'reply' then update mm.replies set score = score + d where id = r.target_id;
    when 'review' then update mm.reviews set score = score + d where id = r.target_id;
    when 'resource' then update mm.resources set score = score + d where id = r.target_id;
  end case;
  return null;
end $$;
create trigger votes_score after insert or delete on mm.votes for each row execute function mm.on_vote();

-- When content goes, its votes and reports go too (they have no foreign key to it).
create function mm.on_content_delete() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text := tg_argv[0];
begin
  delete from mm.votes where target_kind = k and target_id = old.id;
  delete from mm.reports where target_kind = k and target_id = old.id;
  return null;
end $$;
create trigger posts_cleanup after delete on mm.posts for each row execute function mm.on_content_delete('post');
create trigger replies_cleanup after delete on mm.replies for each row execute function mm.on_content_delete('reply');
create trigger reviews_cleanup after delete on mm.reviews for each row execute function mm.on_content_delete('review');
create trigger resources_cleanup after delete on mm.resources for each row execute function mm.on_content_delete('resource');

-- ── Public API ──────────────────────────────────────────────────────────────────────────────
-- Helper to make grants terse: readers callable by everyone, writers only when signed in.

create function public.community_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allowed_domains', s.allowed_domains,
    'ai_daily_per_user', s.ai_daily_per_user,
    'members', (select count(*) from mm.profiles),
    'posts', (select count(*) from mm.posts where not hidden),
    'questions', (select count(*) from mm.posts where kind = 'question' and not hidden),
    'answered', (select count(*) from mm.posts where kind = 'question' and not hidden and (accepted_reply_id is not null or reply_count > 0)),
    'replies', (select count(*) from mm.replies where not hidden),
    'reviews', (select count(*) from mm.reviews where not hidden),
    'resources', (select count(*) from mm.resources where not hidden))
  from mm.settings s
$$;

create function public.me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r jsonb;
begin
  if uid is null then return null; end if;
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'batch', p.batch, 'degree', p.degree, 'branch', p.branch,
    'bio', p.bio, 'show_batch', p.show_batch, 'role', p.role, 'banned', p.banned, 'created_at', p.created_at,
    'email', (select email from auth.users where id = uid))
  into r from mm.profiles p where p.id = uid;
  return r;
end $$;

create function public.update_me(p_handle text, p_branch text, p_bio text, p_show_batch boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); h text := mm.clean(p_handle);
begin
  if h is null or h !~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$' then
    raise exception 'MM_INPUT: handles are 3–24 letters, digits, - or _' using errcode = '22023';
  end if;
  if exists (select 1 from mm.profiles where lower(handle) = lower(h) and id <> uid) then
    raise exception 'MM_INPUT: that handle is taken' using errcode = '23505';
  end if;
  if h ~* '(admin|moderator|minormap|official|augsd)' and not exists (select 1 from mm.profiles where id = uid and lower(handle) = lower(h)) then
    raise exception 'MM_INPUT: please pick a handle that does not look official' using errcode = '22023';
  end if;
  update mm.profiles set handle = h, branch = left(mm.clean(p_branch), 40), bio = left(mm.clean(p_bio), 280),
    show_batch = coalesce(p_show_batch, true) where id = uid;
  return public.me();
end $$;

create function public.delete_me() returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'MM_AUTH: sign in first' using errcode = '28000'; end if;
  delete from auth.users where id = uid; -- cascades to profile and everything they wrote
end $$;

-- Posts ----------------------------------------------------------------------------------------
create function mm.post_json(p mm.posts, uid uuid, full_body boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'title', p.title,
    'body', case when full_body then p.body else left(p.body, 240) end,
    'minor_id', p.minor_id, 'course_code', p.course_code, 'url', p.url,
    'author', mm.author(p.author_id, p.anonymous), 'anonymous', p.anonymous,
    'score', p.score, 'reply_count', p.reply_count, 'accepted_reply_id', p.accepted_reply_id,
    'hidden', p.hidden, 'created_at', p.created_at, 'edited_at', p.edited_at, 'last_activity_at', p.last_activity_at,
    'mine', uid is not null and p.author_id = uid,
    'voted', uid is not null and exists (select 1 from mm.votes v where v.user_id = uid and v.target_kind = 'post' and v.target_id = p.id))
$$;

create function public.list_posts(p_kind text default null, p_minor text default null, p_course text default null,
  p_q text default null, p_sort text default 'active', p_author text default null, p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); mod boolean := mm.is_mod(auth.uid()); q tsquery; lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  aid uuid; items jsonb; total int;
begin
  if mm.clean(p_q) is not null then q := websearch_to_tsquery('english', left(p_q, 200)); end if;
  if p_author is not null then select id into aid from mm.profiles where lower(handle) = lower(p_author); if aid is null then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if; end if;
  with f as (
    select p.* from mm.posts p
    where (p_kind is null or p.kind = p_kind)
      and (p_minor is null or p.minor_id = p_minor)
      and (p_course is null or p.course_code = p_course)
      and (q is null or p.fts @@ q)
      and (aid is null or (p.author_id = aid and not p.anonymous))
      and (not p.hidden or mod or p.author_id = uid)
      and (p_sort is distinct from 'unanswered' or (p.kind = 'question' and p.reply_count = 0))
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

create function public.get_thread(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); mod boolean := mm.is_mod(auth.uid()); p mm.posts; reps jsonb;
begin
  select * into p from mm.posts where id = p_id;
  if not found or (p.hidden and not mod and p.author_id is distinct from uid) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'body', r.body, 'author', mm.author(r.author_id, r.anonymous), 'anonymous', r.anonymous,
      'is_op', r.author_id = p.author_id and r.anonymous = p.anonymous,
      'score', r.score, 'hidden', r.hidden, 'created_at', r.created_at, 'edited_at', r.edited_at,
      'accepted', r.id = p.accepted_reply_id, 'mine', uid is not null and r.author_id = uid,
      'voted', uid is not null and exists (select 1 from mm.votes v where v.user_id = uid and v.target_kind = 'reply' and v.target_id = r.id))
    order by (r.id = p.accepted_reply_id) desc nulls last, r.score desc, r.created_at), '[]'::jsonb)
  into reps from mm.replies r
  where r.post_id = p.id and (not r.hidden or mod or r.author_id = uid);
  return jsonb_build_object('post', mm.post_json(p, uid, true), 'replies', reps, 'can_moderate', mod);
end $$;

create function public.create_post(p_kind text, p_title text, p_body text, p_minor text default null, p_course text default null,
  p_url text default null, p_anonymous boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); new_id bigint;
begin
  perform mm.take(uid, 'post', 8);
  if p_minor is not null and not exists (select 1 from mm.minors where id = p_minor) then raise exception 'MM_INPUT: unknown minor' using errcode = '22023'; end if;
  if p_course is not null and not exists (select 1 from mm.courses where code = p_course) then raise exception 'MM_INPUT: unknown course' using errcode = '22023'; end if;
  insert into mm.posts (kind, title, body, minor_id, course_code, url, author_id, anonymous)
  values (p_kind, mm.clean(p_title), mm.clean(p_body), p_minor, p_course, mm.clean(p_url), uid, coalesce(p_anonymous, false))
  returning id into new_id;
  return new_id;
end $$;

create function public.edit_post(p_id bigint, p_title text, p_body text, p_url text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  update mm.posts set title = mm.clean(p_title), body = mm.clean(p_body), url = mm.clean(p_url), edited_at = now()
  where id = p_id and author_id = uid;
  if not found then raise exception 'MM_FORBIDDEN: you can only edit your own posts' using errcode = '42501'; end if;
end $$;

create function public.delete_post(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  delete from mm.posts where id = p_id and (author_id = uid or mm.is_mod(uid));
  if not found then raise exception 'MM_FORBIDDEN: you can only delete your own posts' using errcode = '42501'; end if;
end $$;

create function public.create_reply(p_post bigint, p_body text, p_anonymous boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); new_id bigint;
begin
  perform mm.take(uid, 'reply', 40);
  if not exists (select 1 from mm.posts where id = p_post and not hidden) then raise exception 'MM_INPUT: that thread is gone' using errcode = '22023'; end if;
  insert into mm.replies (post_id, author_id, body, anonymous) values (p_post, uid, mm.clean(p_body), coalesce(p_anonymous, false))
  returning id into new_id;
  return new_id;
end $$;

create function public.edit_reply(p_id bigint, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  update mm.replies set body = mm.clean(p_body), edited_at = now() where id = p_id and author_id = uid;
  if not found then raise exception 'MM_FORBIDDEN: you can only edit your own replies' using errcode = '42501'; end if;
end $$;

create function public.delete_reply(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  delete from mm.replies where id = p_id and (author_id = uid or mm.is_mod(uid));
  if not found then raise exception 'MM_FORBIDDEN: you can only delete your own replies' using errcode = '42501'; end if;
end $$;

create function public.accept_reply(p_post bigint, p_reply bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  if p_reply is not null and not exists (select 1 from mm.replies where id = p_reply and post_id = p_post) then
    raise exception 'MM_INPUT: that reply is not on this question' using errcode = '22023';
  end if;
  update mm.posts set accepted_reply_id = p_reply where id = p_post and author_id = uid and kind = 'question';
  if not found then raise exception 'MM_FORBIDDEN: only the person who asked can mark an answer' using errcode = '42501'; end if;
end $$;

create function public.toggle_vote(p_kind text, p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); own uuid; s int; on_now boolean;
begin
  case p_kind
    when 'post' then select author_id into own from mm.posts where id = p_id and not hidden;
    when 'reply' then select author_id into own from mm.replies where id = p_id and not hidden;
    when 'review' then select author_id into own from mm.reviews where id = p_id and not hidden;
    when 'resource' then select author_id into own from mm.resources where id = p_id and not hidden;
    else raise exception 'MM_INPUT: unknown item' using errcode = '22023';
  end case;
  if own is null then raise exception 'MM_INPUT: that item is gone' using errcode = '22023'; end if;
  if own = uid then raise exception 'MM_INPUT: you cannot mark your own post helpful' using errcode = '22023'; end if;
  delete from mm.votes where user_id = uid and target_kind = p_kind and target_id = p_id;
  if found then on_now := false; else
    perform mm.take(uid, 'vote', 300);
    insert into mm.votes (user_id, target_kind, target_id) values (uid, p_kind, p_id);
    on_now := true;
  end if;
  execute format('select score from mm.%I where id = $1', case p_kind when 'post' then 'posts' when 'reply' then 'replies' when 'review' then 'reviews' else 'resources' end)
    into s using p_id;
  return jsonb_build_object('voted', on_now, 'score', s);
end $$;

-- Reviews and the Difficulty Index ------------------------------------------------------------
create function public.save_review(p_kind text, p_target text, p_term text, p_difficulty int, p_workload int, p_grading int,
  p_usefulness int, p_recommend boolean, p_body text, p_anonymous boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); rid bigint;
begin
  perform mm.take(uid, 'review', 30);
  if p_kind = 'course' and not exists (select 1 from mm.courses where code = p_target)
     or p_kind = 'minor' and not exists (select 1 from mm.minors where id = p_target)
     or p_kind not in ('course', 'minor') then
    raise exception 'MM_INPUT: unknown course or minor' using errcode = '22023';
  end if;
  insert into mm.reviews (author_id, target_kind, target_id, term, difficulty, workload, grading, usefulness, recommend, body, anonymous)
  values (uid, p_kind, p_target, mm.clean(p_term), p_difficulty, p_workload, p_grading, p_usefulness, p_recommend, mm.clean(p_body), coalesce(p_anonymous, true))
  on conflict (author_id, target_kind, target_id) do update set
    term = excluded.term, difficulty = excluded.difficulty, workload = excluded.workload, grading = excluded.grading,
    usefulness = excluded.usefulness, recommend = excluded.recommend, body = excluded.body, anonymous = excluded.anonymous,
    updated_at = now()
  returning id into rid;
  return rid;
end $$;

create function public.delete_review(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  delete from mm.reviews where id = p_id and (author_id = uid or mm.is_mod(uid));
  if not found then raise exception 'MM_FORBIDDEN: you can only delete your own review' using errcode = '42501'; end if;
end $$;

create function public.list_reviews(p_kind text, p_target text, p_sort text default 'helpful', p_limit int default 20, p_offset int default 0)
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
    where r.target_kind = p_kind and r.target_id = p_target and (not r.hidden or mod or r.author_id = uid)
    order by case when p_sort = 'new' then r.created_at end desc nulls last, r.score desc, r.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0)) x;
  if uid is not null then
    select to_jsonb(r) - 'author_id' into mine from mm.reviews r where r.author_id = uid and r.target_kind = p_kind and r.target_id = p_target;
  end if;
  return jsonb_build_object('items', items, 'mine', mine);
end $$;

-- Aggregates for every course or minor that has at least one review. Small enough to fetch whole.
create function public.review_stats(p_kind text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(target_id, s), '{}'::jsonb) from (
    select r.target_id, jsonb_build_object(
      'n', count(*),
      'difficulty', round(avg(r.difficulty), 2), 'workload', round(avg(r.workload), 2),
      'grading', round(avg(r.grading), 2), 'usefulness', round(avg(r.usefulness), 2),
      'recommend', round(avg(case when r.recommend then 1 else 0 end), 3),
      'terms', (select jsonb_object_agg(t.term, t.c) from (select term, count(*) c from mm.reviews x
                 where x.target_kind = p_kind and x.target_id = r.target_id and x.term is not null and not x.hidden group by term) t)) s
    from mm.reviews r where r.target_kind = p_kind and not r.hidden group by r.target_id) q
$$;

-- Resources -----------------------------------------------------------------------------------
create function public.add_resource(p_course text, p_title text, p_url text, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); rid bigint;
begin
  perform mm.take(uid, 'resource', 20);
  insert into mm.resources (author_id, course_code, title, url, kind) values (uid, p_course, mm.clean(p_title), mm.clean(p_url), p_kind)
  returning id into rid;
  return rid;
exception when unique_violation then
  raise exception 'MM_INPUT: someone already added that link for this course' using errcode = '23505';
end $$;

create function public.list_resources(p_course text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'url', r.url, 'kind', r.kind, 'score', r.score,
      'author', mm.author(r.author_id, false), 'created_at', r.created_at, 'hidden', r.hidden,
      'mine', auth.uid() is not null and r.author_id = auth.uid(),
      'voted', auth.uid() is not null and exists (select 1 from mm.votes v where v.user_id = auth.uid() and v.target_kind = 'resource' and v.target_id = r.id))
    order by r.score desc, r.created_at desc), '[]'::jsonb)
  from mm.resources r where r.course_code = p_course and (not r.hidden or mm.is_mod(auth.uid()) or r.author_id = auth.uid())
$$;

create function public.delete_resource(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  delete from mm.resources where id = p_id and (author_id = uid or mm.is_mod(uid));
  if not found then raise exception 'MM_FORBIDDEN: you can only remove links you added' using errcode = '42501'; end if;
end $$;

-- Reports and moderation ---------------------------------------------------------------------
create function public.report(p_kind text, p_id bigint, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); n int;
begin
  perform mm.take(uid, 'report', 30);
  insert into mm.reports (reporter_id, target_kind, target_id, reason, note) values (uid, p_kind, p_id, p_reason, left(mm.clean(p_note), 500))
  on conflict (reporter_id, target_kind, target_id) do nothing;
  select count(*) into n from mm.reports where target_kind = p_kind and target_id = p_id and resolved_at is null;
  if n >= 3 then -- three separate people: hide until a moderator looks
    case p_kind
      when 'post' then update mm.posts set hidden = true where id = p_id;
      when 'reply' then update mm.replies set hidden = true where id = p_id;
      when 'review' then update mm.reviews set hidden = true where id = p_id;
      when 'resource' then update mm.resources set hidden = true where id = p_id;
    end case;
  end if;
end $$;

create function mm.require_mod() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  if not mm.is_mod(uid) then raise exception 'MM_FORBIDDEN: moderators only' using errcode = '42501'; end if;
  return uid;
end $$;

create function public.mod_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := mm.require_mod(); r jsonb;
begin
  select coalesce(jsonb_agg(x order by x->>'last_at' desc), '[]'::jsonb) into r from (
    select jsonb_build_object('kind', g.target_kind, 'id', g.target_id, 'count', g.c, 'reasons', g.reasons, 'notes', g.notes,
      'last_at', g.last_at, 'report_ids', g.ids,
      'item', case g.target_kind
        when 'post' then (select jsonb_build_object('title', p.title, 'body', p.body, 'hidden', p.hidden, 'thread', p.id, 'author', (select handle from mm.profiles where id = p.author_id)) from mm.posts p where p.id = g.target_id)
        when 'reply' then (select jsonb_build_object('body', y.body, 'hidden', y.hidden, 'thread', y.post_id, 'author', (select handle from mm.profiles where id = y.author_id)) from mm.replies y where y.id = g.target_id)
        when 'review' then (select jsonb_build_object('body', y.body, 'hidden', y.hidden, 'target', y.target_id, 'author', (select handle from mm.profiles where id = y.author_id)) from mm.reviews y where y.id = g.target_id)
        when 'resource' then (select jsonb_build_object('title', y.title, 'body', y.url, 'hidden', y.hidden, 'target', y.course_code, 'author', (select handle from mm.profiles where id = y.author_id)) from mm.resources y where y.id = g.target_id)
      end) x
    from (select target_kind, target_id, count(*) c, jsonb_agg(distinct reason) reasons,
            jsonb_agg(note) filter (where note is not null) notes, max(created_at) last_at, jsonb_agg(id) ids
          from mm.reports where resolved_at is null group by target_kind, target_id) g) q;
  return r;
end $$;

create function public.mod_set_hidden(p_kind text, p_id bigint, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod();
begin
  case p_kind
    when 'post' then update mm.posts set hidden = p_hidden where id = p_id;
    when 'reply' then update mm.replies set hidden = p_hidden where id = p_id;
    when 'review' then update mm.reviews set hidden = p_hidden where id = p_id;
    when 'resource' then update mm.resources set hidden = p_hidden where id = p_id;
    else raise exception 'MM_INPUT: unknown item' using errcode = '22023';
  end case;
  update mm.reports set resolved_at = now(), resolved_by = uid where target_kind = p_kind and target_id = p_id and resolved_at is null;
end $$;

create function public.mod_dismiss(p_kind text, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod();
begin
  update mm.reports set resolved_at = now(), resolved_by = uid where target_kind = p_kind and target_id = p_id and resolved_at is null;
end $$;

create function public.mod_ban(p_handle text, p_banned boolean) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.require_mod();
begin
  update mm.profiles set banned = p_banned where lower(handle) = lower(p_handle) and role = 'member';
  if not found then raise exception 'MM_INPUT: no member with that handle (moderators cannot be suspended here)' using errcode = '22023'; end if;
end $$;

create function public.admin_set_role(p_handle text, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  if not exists (select 1 from mm.profiles where id = uid and role = 'admin') then raise exception 'MM_FORBIDDEN: admins only' using errcode = '42501'; end if;
  update mm.profiles set role = p_role where lower(handle) = lower(p_handle);
  if not found then raise exception 'MM_INPUT: no member with that handle' using errcode = '22023'; end if;
end $$;

-- People pages --------------------------------------------------------------------------------
create function mm.points_since(since timestamptz) returns table (uid uuid, points bigint, answers bigint, accepted bigint)
language sql stable security definer set search_path = '' as $$
  with c as (
    select author_id, score, 0 as ans, 0 as acc from mm.posts where not anonymous and not hidden and created_at >= since
    union all
    select r.author_id, r.score, 1, case when p.accepted_reply_id = r.id then 1 else 0 end
      from mm.replies r join mm.posts p on p.id = r.post_id
      where not r.anonymous and not r.hidden and r.created_at >= since
    union all
    select author_id, score, 0, 0 from mm.reviews where not anonymous and not hidden and created_at >= since
    union all
    select author_id, score + 1, 0, 0 from mm.resources where not hidden and created_at >= since
  )
  select author_id, sum(score) + sum(ans) * 2 + sum(acc) * 10, sum(ans), sum(acc) from c group by author_id
$$;

create function public.leaderboard(p_days int default null, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('handle', pr.handle, 'role', pr.role,
      'batch', case when pr.show_batch then pr.batch end, 'degree', case when pr.show_batch then pr.degree end,
      'points', t.points, 'answers', t.answers, 'accepted', t.accepted) order by t.points desc, t.accepted desc), '[]'::jsonb)
  from (select * from mm.points_since(case when p_days is null then '-infinity'::timestamptz else now() - make_interval(days => p_days) end)
        where points > 0 order by points desc limit least(greatest(coalesce(p_limit, 20), 1), 100)) t
  join mm.profiles pr on pr.id = t.uid and not pr.banned
$$;

create function public.get_profile(p_handle text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pr mm.profiles; pts record;
begin
  select * into pr from mm.profiles where lower(handle) = lower(p_handle);
  if not found then return null; end if;
  select * into pts from mm.points_since('-infinity') where uid = pr.id;
  return jsonb_build_object('handle', pr.handle, 'role', pr.role, 'branch', pr.branch, 'bio', pr.bio,
    'batch', case when pr.show_batch then pr.batch end, 'degree', case when pr.show_batch then pr.degree end,
    'joined', date_trunc('month', pr.created_at), 'banned', pr.banned,
    'points', coalesce(pts.points, 0), 'answers', coalesce(pts.answers, 0), 'accepted', coalesce(pts.accepted, 0),
    'replies', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('id', r.id, 'post_id', r.post_id, 'title', p.title, 'body', left(r.body, 200), 'score', r.score,
          'accepted', p.accepted_reply_id = r.id, 'created_at', r.created_at) x
        from mm.replies r join mm.posts p on p.id = r.post_id
        where r.author_id = pr.id and not r.anonymous and not r.hidden and not p.hidden order by r.created_at desc limit 20) s));
end $$;

create function public.my_activity() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := mm.caller();
begin
  return jsonb_build_object(
    'posts', (select coalesce(jsonb_agg(mm.post_json(p, uid, false) order by p.last_activity_at desc), '[]'::jsonb) from mm.posts p where p.author_id = uid),
    'replies_to_me', (select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
        select jsonb_build_object('id', r.id, 'post_id', p.id, 'title', p.title, 'body', left(r.body, 200),
          'author', mm.author(r.author_id, r.anonymous), 'created_at', r.created_at) x
        from mm.replies r join mm.posts p on p.id = r.post_id
        where p.author_id = uid and r.author_id <> uid and not r.hidden order by r.created_at desc limit 30) s),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', target_kind, 'target', target_id, 'recommend', recommend, 'created_at', created_at)), '[]'::jsonb) from mm.reviews where author_id = uid),
    'resources', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'course', course_code, 'title', title, 'url', url)), '[]'::jsonb) from mm.resources where author_id = uid));
end $$;

-- Threads about one course or minor, for the course and minor pages.
create function public.related_posts(p_minor text default null, p_course text default null, p_limit int default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(mm.post_json(p, auth.uid(), false) order by p.last_activity_at desc), '[]'::jsonb)
  from mm.posts p
  where p.id in (select id from mm.posts where not hidden
                   and ((p_minor is not null and minor_id = p_minor) or (p_course is not null and course_code = p_course))
                 order by last_activity_at desc limit least(greatest(coalesce(p_limit, 5), 1), 20))
$$;

-- The AI assistant: called by the server with the user's token before each question.
create function public.ai_take_quota() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := mm.caller(); s mm.settings;
begin
  select * into s from mm.settings;
  perform mm.take('00000000-0000-0000-0000-000000000000', 'ai_total', s.ai_daily_total);
  perform mm.take(uid, 'ai', s.ai_daily_per_user);
  return jsonb_build_object('left', s.ai_daily_per_user - (select n from mm.quotas where user_id = uid and bucket = 'ai' and day = (now() at time zone 'Asia/Kolkata')::date));
end $$;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema mm from public, anon, authenticated;
do $$ declare f text; readers text[] := array['community_info','me','list_posts','get_thread','list_reviews','review_stats',
  'list_resources','leaderboard','get_profile','related_posts'];
begin
  for f in select 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in (select unnest(readers)) loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  for f in select 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('update_me','delete_me','create_post','edit_post','delete_post',
             'create_reply','edit_reply','delete_reply','accept_reply','toggle_vote','save_review','delete_review',
             'add_resource','delete_resource','report','mod_queue','mod_set_hidden','mod_dismiss','mod_ban','admin_set_role',
             'my_activity','ai_take_quota') loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
