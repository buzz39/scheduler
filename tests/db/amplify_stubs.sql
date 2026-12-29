-- Stand-ins for what the Amplify backend provides, so the migrations can run on
-- a plain PostgreSQL. Never applied to a real backend.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth."user" (id text primary key, email text, name text);
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns text language sql stable as $$ select auth.jwt() ->> 'sub' $$;
create function auth.email() returns text language sql stable as $$ select auth.jwt() ->> 'email' $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
grant usage on schema auth, public to anon, authenticated, service_role;
-- service_role has full access on the real backend.
alter default privileges in schema public grant all on tables to service_role;
