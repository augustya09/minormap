-- Exercises the community API as simulated users. Everything runs in one block that ends by
-- raising its results as an error, so the whole test rolls back and leaves no data behind.
-- Run it in the Supabase SQL editor (or via the MCP execute_sql tool) and read the error text.
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $f$
begin
  execute 'reset role';
  if u is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $f$;

do $$
declare
  u1 uuid := 'a1111111-1111-4111-8111-111111111111';
  u2 uuid := 'a2222222-2222-4222-8222-222222222222';
  u3 uuid := 'a3333333-3333-4333-8333-333333333333';
  res jsonb := '[]'::jsonb; pid bigint; apid bigint; rid bigint; j jsonb; e text; i int;
begin
  update mm.settings set allowed_domains = array['pilani.bits-pilani.ac.in', 'minormap.test'];

  -- 1. Sign-up is limited to allowed domains.
  begin
    insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'someone@gmail.com', now(), now());
    res := res || jsonb_build_object('t', 'gmail rejected', 'ok', false);
  exception when others then
    res := res || jsonb_build_object('t', 'gmail rejected', 'ok', sqlerrm like 'MM_DOMAIN%');
  end;
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
    (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f20220001@minormap.test', now(), now()),
    (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f20250002@minormap.test', now(), now()),
    (u3, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'h20240003@minormap.test', now(), now());
  select jsonb_build_object('t', 'profiles derive batch', 'ok', count(*) = 3 and bool_and(handle ~ '^[A-Z][a-z]+[A-Z][a-z]+\d+$'),
    'info', jsonb_agg(jsonb_build_object('h', handle, 'b', batch, 'd', degree))) into j
    from mm.profiles where id in (u1, u2, u3) and ((id = u1 and batch = 2022 and degree = 'f') or (id = u2 and batch = 2025) or (id = u3 and degree = 'h'));
  res := res || j;

  -- 2. Asking, answering, helpful marks, accepted answer.
  perform pg_temp.act(u1);
  pid := public.create_post('question', 'Is the Data Science minor heavy on maths?', 'Thinking of taking machine learning next sem.', 'data-science', 'BITS F464', null, false);
  perform pg_temp.act(u2);
  rid := public.create_reply(pid, 'Yes, Foundations of Data Science needs solid probability.', false);
  j := public.toggle_vote('post', pid);
  res := res || jsonb_build_object('t', 'vote counts', 'ok', (j->>'score')::int = 1 and (j->>'voted')::boolean, 'info', j);
  begin perform public.accept_reply(pid, rid); res := res || jsonb_build_object('t', 'only asker accepts', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'only asker accepts', 'ok', sqlerrm like 'MM_FORBIDDEN%'); end;
  perform pg_temp.act(u1);
  begin perform public.toggle_vote('post', pid); res := res || jsonb_build_object('t', 'no self vote', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'no self vote', 'ok', sqlerrm like 'MM_INPUT%'); end;
  perform public.accept_reply(pid, rid);
  perform public.toggle_vote('reply', rid);

  -- 3. Anonymous posts hide their author from everyone else.
  perform pg_temp.act(u2);
  apid := public.create_post('discussion', 'Honest take on the Finance minor workload', 'It is a lot of reading.', 'finance', null, null, true);
  perform pg_temp.act(null);
  j := public.list_posts();
  res := res || jsonb_build_object('t', 'anon sees list', 'ok', jsonb_array_length(j->'items') = 2, 'info', j->'total');
  select jsonb_build_object('t', 'anonymous author masked', 'ok', x->'author' = 'null'::jsonb and not (x->>'mine')::boolean)
    into j from jsonb_array_elements(public.list_posts()->'items') x where (x->>'id')::bigint = apid;
  res := res || j;
  j := public.get_thread(pid);
  res := res || jsonb_build_object('t', 'thread with accepted answer', 'ok',
    (j->'post'->>'accepted_reply_id')::bigint = rid and (j->'replies'->0->>'accepted')::boolean and (j->'replies'->0->>'score')::int = 1
    and j->'post'->'author'->>'batch' = '2022', 'info', j->'replies'->0->'author');
  perform pg_temp.act(u2);
  select jsonb_build_object('t', 'author still sees own anonymous post as mine', 'ok', (x->>'mine')::boolean)
    into j from jsonb_array_elements(public.list_posts()->'items') x where (x->>'id')::bigint = apid;
  res := res || j;

  -- 4. Anonymous visitors cannot write; nobody can read the tables directly.
  perform pg_temp.act(null);
  begin perform public.create_post('question', 'Should not be allowed at all', 'x'); res := res || jsonb_build_object('t', 'anon cannot post', 'ok', false);
  exception when insufficient_privilege then res := res || jsonb_build_object('t', 'anon cannot post', 'ok', true); end;
  perform pg_temp.act(u1);
  begin perform count(*) from mm.posts; res := res || jsonb_build_object('t', 'tables hidden', 'ok', false);
  exception when insufficient_privilege then res := res || jsonb_build_object('t', 'tables hidden', 'ok', true); end;
  begin perform count(*) from mm.profiles; res := res || jsonb_build_object('t', 'profiles hidden', 'ok', false);
  exception when insufficient_privilege then res := res || jsonb_build_object('t', 'profiles hidden', 'ok', true); end;

  -- 5. Reviews and stats.
  perform public.save_review('course', 'CS F320', '2024-25 Sem 1', 4, 4, 3, 5, true, 'Tough but worth it.', true);
  perform pg_temp.act(u2);
  perform public.save_review('course', 'CS F320', '2024-25 Sem 2', 2, 3, 4, 4, true, null, false);
  perform pg_temp.act(u1);
  perform public.save_review('course', 'CS F320', '2024-25 Sem 1', 5, 4, 3, 5, false, 'Updated.', true); -- edit, not a duplicate
  perform pg_temp.act(null);
  j := public.review_stats('course')->'CS F320';
  res := res || jsonb_build_object('t', 'review stats', 'ok', (j->>'n')::int = 2 and (j->>'difficulty')::numeric = 3.5 and (j->'terms'->>'2024-25 Sem 1')::int = 1, 'info', j);
  j := public.list_reviews('course', 'CS F320');
  res := res || jsonb_build_object('t', 'anonymous review masked', 'ok', jsonb_array_length(j->'items') = 2
    and exists (select 1 from jsonb_array_elements(j->'items') x where x->'author' = 'null'::jsonb)
    and exists (select 1 from jsonb_array_elements(j->'items') x where x->'author'->>'batch' = '2025'));
  begin
    perform pg_temp.act(u1);
    perform public.save_review('course', 'XX F999', null, 3, 3, 3, 3, true, null, true);
    res := res || jsonb_build_object('t', 'unknown course rejected', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'unknown course rejected', 'ok', sqlerrm like 'MM_INPUT%'); end;

  -- 6. Links: https only, no duplicates.
  perform pg_temp.act(u1);
  begin perform public.add_resource('CS F320', 'Notes', 'http://example.com/notes', 'notes'); res := res || jsonb_build_object('t', 'http link rejected', 'ok', false);
  exception when check_violation then res := res || jsonb_build_object('t', 'http link rejected', 'ok', true); end;
  perform public.add_resource('CS F320', 'Lecture notes', 'https://example.com/notes', 'notes');
  begin perform public.add_resource('CS F320', 'Same notes', 'https://example.com/notes', 'notes'); res := res || jsonb_build_object('t', 'duplicate link rejected', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'duplicate link rejected', 'ok', sqlerrm like 'MM_INPUT%'); end;
  perform pg_temp.act(null);
  res := res || jsonb_build_object('t', 'links listed', 'ok', jsonb_array_length(public.list_resources('CS F320')) = 1);

  -- 7. Three reports hide a post until a moderator looks.
  for i in 1..3 loop
    perform pg_temp.act((array[u1, u2, u3])[i]);
    perform public.report('post', apid, 'spam', null);
  end loop;
  perform pg_temp.act(null);
  res := res || jsonb_build_object('t', 'reported post hidden', 'ok', (public.list_posts()->>'total')::int = 1);
  perform pg_temp.act(u1);
  begin perform public.mod_queue(); res := res || jsonb_build_object('t', 'members cannot moderate', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'members cannot moderate', 'ok', sqlerrm like 'MM_FORBIDDEN%'); end;
  execute 'reset role';
  update mm.profiles set role = 'mod' where id = u1;
  perform pg_temp.act(u1);
  j := public.mod_queue();
  res := res || jsonb_build_object('t', 'mod queue', 'ok', jsonb_array_length(j) = 1 and (j->0->>'count')::int = 3);
  perform public.mod_set_hidden('post', apid, false);
  perform pg_temp.act(null);
  res := res || jsonb_build_object('t', 'mod restores post', 'ok', (public.list_posts()->>'total')::int = 2);

  -- 8. Search, leaderboard, profile, handles.
  res := res || jsonb_build_object('t', 'search', 'ok', (public.list_posts(p_q => 'maths machine')->>'total')::int = 1);
  j := public.leaderboard();
  res := res || jsonb_build_object('t', 'leaderboard', 'ok', jsonb_array_length(j) >= 2, 'info', j);
  perform pg_temp.act(u2);
  begin perform public.update_me('SiteAdmin', null, null, true); res := res || jsonb_build_object('t', 'official handle blocked', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'official handle blocked', 'ok', sqlerrm like 'MM_INPUT%'); end;
  j := public.update_me('Ravi_25', 'ECE', 'Second year', false);
  res := res || jsonb_build_object('t', 'update profile', 'ok', j->>'handle' = 'Ravi_25');
  perform pg_temp.act(null);
  j := public.get_profile('ravi_25');
  res := res || jsonb_build_object('t', 'hidden batch stays hidden', 'ok', j->'batch' = 'null'::jsonb and j->>'branch' = 'ECE', 'info', j - 'replies');

  -- 9. Daily limits.
  perform pg_temp.act(u3);
  begin
    for i in 1..9 loop perform public.create_post('discussion', 'Rate limit test post ' || i, 'x'); end loop;
    res := res || jsonb_build_object('t', 'post limit', 'ok', false);
  exception when others then res := res || jsonb_build_object('t', 'post limit', 'ok', sqlerrm like 'MM_LIMIT%', 'info', sqlerrm); end;
  perform pg_temp.act(u1);
  j := public.ai_take_quota();
  res := res || jsonb_build_object('t', 'ai quota', 'ok', (j->>'left')::int = 19);

  -- 10. Deleting an account removes everything it wrote and its votes.
  perform pg_temp.act(u2);
  perform public.delete_me();
  execute 'reset role';
  res := res || jsonb_build_object('t', 'account deleted with content', 'ok',
    not exists (select 1 from auth.users where id = u2) and not exists (select 1 from mm.replies where author_id = u2)
    and (select score from mm.posts where id = pid) = 0 and (select accepted_reply_id from mm.posts where id = pid) is null
    and not exists (select 1 from mm.posts where id = apid));

  raise exception 'RESULTS %', jsonb_build_object('passed', (select count(*) from jsonb_array_elements(res) x where (x->>'ok')::boolean),
    'total', jsonb_array_length(res), 'failed', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(res) x where not coalesce((x->>'ok')::boolean, false)));
end $$;
