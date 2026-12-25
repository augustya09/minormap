-- The few pieces of Supabase the migrations rely on, for running the tests on a plain Postgres.
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (
  id uuid primary key, instance_id uuid, aud text, role text, email text, raw_app_meta_data jsonb,
  created_at timestamptz, updated_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid
$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
