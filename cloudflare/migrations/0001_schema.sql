-- MinorMap's community database (Cloudflare D1, which is SQLite).
--
-- Nothing outside the Worker in ../src can reach these tables, and the Worker only offers the functions in
-- src/api.ts, each of which checks who is asking. Rules that must hold whatever the code does (limits,
-- counts, what happens when someone leaves) are kept here as constraints and triggers.
--
-- Times are UTC text such as 2026-12-25T09:30:00.000Z. Days are dates in India. Booleans are 0 or 1.

-- ── Settings ─────────────────────────────────────────────────────────────────────────────────
create table settings (
  id integer primary key check (id = 1),
  allowed_domains text not null default '["pilani.bits-pilani.ac.in"]' check (json_valid(allowed_domains)),
  ai_daily_per_user integer not null default 20,
  ai_daily_total integer not null default 400,
  min_ratings integer not null default 5,
  secret text not null -- mixed into fingerprints, so they can't be matched to a list of addresses
);
insert into settings (id, secret) values (1, lower(hex(randomblob(32))));

-- ── Catalog (filled from the site's data in 0002_catalog.sql) ───────────────────────────────
create table minors (id text primary key, name text not null, line text not null);
create table courses (code text primary key, title text not null);

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- The private half: what Google told us. Only the sign-in code and the owner's own page read it.
create table users (
  id text primary key,
  sub text not null unique,                        -- Google's number for the account
  email text not null unique collate nocase,
  fp text not null,                                -- one-way fingerprint of the address
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- Browsers that are signed in. Holds a hash of the cookie, so a copy of this table signs nobody in.
create table sessions (
  hash text primary key,
  user_id text not null references users(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  seen_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at text not null
);
create index sessions_user on sessions (user_id);

-- The public half.
create table profiles (
  id text primary key references users(id) on delete cascade,
  handle text not null unique collate nocase check (length(handle) between 3 and 24),
  batch integer check (batch between 1964 and 2100),
  degree text check (degree in ('f', 'h', 'p')),
  branch text check (length(branch) <= 40),
  bio text check (length(bio) <= 280),
  show_batch integer not null default 1 check (show_batch in (0, 1)),
  role text not null default 'member' check (role in ('member', 'mod', 'admin')),
  banned integer not null default 0 check (banned in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- What is kept when someone leaves: the fingerprint of their address, never the address. It is there so that
-- deleting an account and joining again can't lift a suspension or reset the day's limits. Rows for people
-- who weren't suspended are cleared after two days.
create table former (
  fp text primary key,
  banned integer not null,
  quotas text not null default '{}' check (json_valid(quotas)),
  day text not null,
  left_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Content ─────────────────────────────────────────────────────────────────────────────────
create table posts (
  id integer primary key autoincrement,
  kind text not null check (kind in ('question', 'discussion', 'showcase', 'story')),
  minor_id text references minors(id),
  course_code text references courses(code),
  title text not null check (length(title) between 8 and 160),
  body text not null check (length(body) between 1 and 8000),
  url text check (url like 'https://%' and length(url) <= 500),
  author_id text references profiles(id) on delete cascade, -- null once the question has been deleted
  anonymous integer not null default 0 check (anonymous in (0, 1)),
  score integer not null default 0,
  reply_count integer not null default 0,   -- replies people can see
  answer_count integer not null default 0,  -- the ones that aren't the author talking to themselves
  accepted_reply_id integer references replies(id) on delete set null,
  hidden integer not null default 0 check (hidden in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  edited_at text,
  last_activity_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at text,
  cleared_at text                           -- a moderator looked at it and kept it
);
create index posts_active on posts (last_activity_at desc);
create index posts_kind on posts (kind, last_activity_at desc);
create index posts_minor on posts (minor_id, last_activity_at desc);
create index posts_course on posts (course_code, last_activity_at desc);
create index posts_author on posts (author_id);
create index posts_accepted on posts (accepted_reply_id);

create table replies (
  id integer primary key autoincrement,
  post_id integer not null references posts(id) on delete cascade,
  author_id text not null references profiles(id) on delete cascade,
  body text not null check (length(body) between 1 and 6000),
  anonymous integer not null default 0 check (anonymous in (0, 1)),
  score integer not null default 0,
  hidden integer not null default 0 check (hidden in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  edited_at text,
  cleared_at text
);
create index replies_post on replies (post_id, created_at);
create index replies_author on replies (author_id);

create table reviews (
  id integer primary key autoincrement,
  author_id text not null references profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('course', 'minor')),
  target_id text not null,
  term text check (term glob '20[0-9][0-9]-[0-9][0-9] *'),
  difficulty integer not null check (difficulty between 1 and 5),
  workload integer not null check (workload between 1 and 5),
  grading integer check (grading between 1 and 5),
  usefulness integer check (usefulness between 1 and 5),
  recommend integer not null check (recommend in (0, 1)),
  body text check (length(body) <= 3000),
  anonymous integer not null default 1 check (anonymous in (0, 1)),
  score integer not null default 0,
  hidden integer not null default 0 check (hidden in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text,
  cleared_at text,
  unique (author_id, target_kind, target_id)
);
create index reviews_target on reviews (target_kind, target_id);

create table resources (
  id integer primary key autoincrement,
  author_id text not null references profiles(id) on delete cascade,
  course_code text not null references courses(code),
  title text not null check (length(title) between 3 and 120),
  url text not null check (url like 'https://%' and length(url) <= 500),
  kind text not null check (kind in ('notes', 'pyq', 'slides', 'book', 'video', 'other')),
  score integer not null default 0,
  hidden integer not null default 0 check (hidden in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  cleared_at text,
  unique (course_code, url)
);
create index resources_author on resources (author_id);

-- One "helpful" mark per person per item.
create table votes (
  user_id text not null references profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id integer not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (user_id, target_kind, target_id)
) without rowid;
create index votes_target on votes (target_kind, target_id);

create table reports (
  id integer primary key autoincrement,
  reporter_id text not null references profiles(id) on delete cascade,
  target_kind text not null check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id integer not null,
  reason text not null check (reason in ('spam', 'abuse', 'wrong', 'personal', 'other')),
  note text check (length(note) <= 500),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at text,
  resolved_by text references profiles(id) on delete set null,
  outcome text check (outcome in ('upheld', 'dismissed')),
  unique (reporter_id, target_kind, target_id)
);
create index reports_target on reports (target_kind, target_id);
create index reports_open on reports (created_at) where resolved_at is null;
create index reports_resolver on reports (resolved_by);

-- ── Notices, moderation log, inbox, errors ───────────────────────────────────────────────────
create table notices (
  id integer primary key autoincrement,
  user_id text not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('reply', 'accepted', 'hidden', 'restored', 'removed')),
  target_kind text check (target_kind in ('post', 'reply', 'review', 'resource')),
  target_id integer,
  post_id integer references posts(id) on delete cascade,
  reply_id integer references replies(id) on delete cascade,
  label text,
  reason text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  seen_at text
);
create index notices_user on notices (user_id, id desc);
create index notices_unread on notices (user_id) where seen_at is null;
create index notices_post on notices (post_id);
create index notices_reply on notices (reply_id);

create table mod_log (
  id integer primary key autoincrement,
  mod_id text references profiles(id) on delete set null,
  action text not null,
  target_kind text,
  target_id integer,
  detail text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index mod_log_mod on mod_log (mod_id);

create table feedback (
  id integer primary key autoincrement,
  user_id text references profiles(id) on delete set null,
  kind text not null check (kind in ('problem', 'appeal')),
  page text check (length(page) <= 300),
  message text not null check (length(message) between 5 and 2000),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at text,
  resolved_by text references profiles(id) on delete set null
);
create index feedback_user on feedback (user_id);
create index feedback_resolver on feedback (resolved_by);
create index feedback_open on feedback (id) where resolved_at is null;

-- Script errors from visitors' browsers and the assistant, counted per message and page. No account, no query string.
create table errors (
  fp text primary key,
  message text not null,
  page text,
  n integer not null default 1,
  first_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Daily limits ─────────────────────────────────────────────────────────────────────────────
-- Going over a limit breaks the named rule, which undoes the whole write it was part of.
create table quotas (
  user_id text not null references profiles(id) on delete cascade,
  bucket text not null,
  day text not null default (date('now', '+330 minutes')),
  n integer not null default 1,
  lim integer not null,
  primary key (user_id, bucket, day),
  constraint MM_LIMIT check (n <= lim)
) without rowid;
create table totals ( -- the same, for the whole site
  bucket text not null,
  day text not null default (date('now', '+330 minutes')),
  n integer not null default 1,
  lim integer not null,
  primary key (bucket, day),
  constraint MM_TOTAL check (n <= lim)
) without rowid;

-- Numbers that take a while to add up, kept until something is written. See cached() in src/db.ts.
create table cached (key text primary key, value text not null, at text not null) without rowid;

-- ── Search ───────────────────────────────────────────────────────────────────────────────────
create virtual table posts_fts using fts5(title, course, body, tokenize = 'porter unicode61');
create trigger posts_fts_add after insert on posts begin
  insert into posts_fts (rowid, title, course, body) values (new.id, new.title, coalesce(new.course_code, ''), new.body);
end;
create trigger posts_fts_edit after update of title, body, course_code on posts begin
  update posts_fts set title = new.title, course = coalesce(new.course_code, ''), body = new.body where rowid = new.id;
end;

-- ── Keeping counts right ─────────────────────────────────────────────────────────────────────
create trigger replies_add after insert on replies begin
  update posts set last_activity_at = new.created_at,
    reply_count = (select count(*) from replies r where r.post_id = new.post_id and r.hidden = 0),
    answer_count = (select count(*) from replies r where r.post_id = new.post_id and r.hidden = 0 and r.author_id is not posts.author_id)
  where id = new.post_id;
end;
create trigger replies_hide after update of hidden on replies begin
  update posts set
    reply_count = (select count(*) from replies r where r.post_id = new.post_id and r.hidden = 0),
    answer_count = (select count(*) from replies r where r.post_id = new.post_id and r.hidden = 0 and r.author_id is not posts.author_id)
  where id = new.post_id;
end;
create trigger replies_gone after delete on replies begin
  delete from votes where target_kind = 'reply' and target_id = old.id;
  delete from reports where target_kind = 'reply' and target_id = old.id;
  update posts set
    reply_count = (select count(*) from replies r where r.post_id = old.post_id and r.hidden = 0),
    answer_count = (select count(*) from replies r where r.post_id = old.post_id and r.hidden = 0 and r.author_id is not posts.author_id)
  where id = old.post_id;
  -- A deleted question whose last answer goes has nothing left to keep.
  delete from posts where id = old.post_id and deleted_at is not null and not exists (select 1 from replies r where r.post_id = old.post_id);
end;

create trigger votes_add after insert on votes begin
  update posts set score = score + 1 where new.target_kind = 'post' and id = new.target_id;
  update replies set score = score + 1 where new.target_kind = 'reply' and id = new.target_id;
  update reviews set score = score + 1 where new.target_kind = 'review' and id = new.target_id;
  update resources set score = score + 1 where new.target_kind = 'resource' and id = new.target_id;
end;
create trigger votes_gone after delete on votes begin
  update posts set score = score - 1 where old.target_kind = 'post' and id = old.target_id;
  update replies set score = score - 1 where old.target_kind = 'reply' and id = old.target_id;
  update reviews set score = score - 1 where old.target_kind = 'review' and id = old.target_id;
  update resources set score = score - 1 where old.target_kind = 'resource' and id = old.target_id;
end;

-- When content goes, its votes and reports go too (they have no foreign key to it).
create trigger posts_gone after delete on posts begin
  delete from posts_fts where rowid = old.id;
  delete from votes where target_kind = 'post' and target_id = old.id;
  delete from reports where target_kind = 'post' and target_id = old.id;
end;
create trigger reviews_gone after delete on reviews begin
  delete from votes where target_kind = 'review' and target_id = old.id;
  delete from reports where target_kind = 'review' and target_id = old.id;
end;
create trigger resources_gone after delete on resources begin
  delete from votes where target_kind = 'resource' and target_id = old.id;
  delete from reports where target_kind = 'resource' and target_id = old.id;
end;

-- ── Deleted questions ────────────────────────────────────────────────────────────────────────
-- Marking a post deleted takes its words and author away and leaves the thread for the people who replied.
create trigger posts_blank after update of deleted_at on posts when old.deleted_at is null and new.deleted_at is not null begin
  delete from votes where target_kind = 'post' and target_id = new.id;
  delete from reports where target_kind = 'post' and target_id = new.id;
  update posts set title = 'Deleted ' || kind, body = 'Deleted.', url = null, author_id = null, anonymous = 1, score = 0, edited_at = null
  where id = new.id;
end;

-- ── Leaving ──────────────────────────────────────────────────────────────────────────────────
-- Runs before the account's rows are deleted, however that is done: here, or by hand in the dashboard.
create trigger users_leave before delete on users begin
  insert into former (fp, banned, quotas, day)
    select old.fp, p.banned, (select json_group_object(q.bucket, json_object('n', q.n, 'lim', q.lim)) from quotas q where q.user_id = old.id and q.day = date('now', '+330 minutes')), date('now', '+330 minutes')
    from profiles p where p.id = old.id
      and (p.banned = 1 or exists (select 1 from quotas q where q.user_id = old.id and q.day = date('now', '+330 minutes')))
    on conflict (fp) do update set banned = excluded.banned, quotas = excluded.quotas, day = excluded.day, left_at = excluded.left_at;
  update posts set deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    where author_id = old.id and deleted_at is null
      and exists (select 1 from replies r where r.post_id = posts.id and r.author_id <> old.id);
end;
