-- mm.take's parameter "bucket" clashed with the column of the same name.
drop function mm.take(uuid, text, integer);
create function mm.take(p_uid uuid, p_bucket text, p_lim int) returns void language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  insert into mm.quotas (user_id, bucket) values (p_uid, p_bucket)
  on conflict (user_id, bucket, day) do update set n = mm.quotas.n + 1
  returning n into c;
  if c > p_lim then raise exception 'MM_LIMIT: daily limit reached (% per day). Try again tomorrow.', p_lim using errcode = '53400'; end if;
end $$;
revoke execute on function mm.take(uuid, text, integer) from public, anon, authenticated;
