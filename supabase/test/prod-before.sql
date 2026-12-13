-- Structure of the production database before 20261213160000_espaces_prives (read on 13 Dec 2026),
-- plus the Supabase roles, to test the migration on a local Postgres.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema extensions; create schema private;
grant usage on schema public, extensions to anon, authenticated;
create table private.settings (key text primary key, value text not null);
insert into private.settings values ('studio_key', 'ancien-mot-de-passe');
create function public.calque_authorized() returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((current_setting('request.headers', true)::json ->> 'x-studio-key') = (select value from private.settings where key = 'studio_key'), false);
$$;
create table public.projects (id text primary key, name text not null, preset text, doc jsonb not null, version integer not null default 0,
  history jsonb not null default '{}', log jsonb not null default '[]', updated_at timestamptz not null default now());
create table public.files (name text primary key, kind text not null check (kind = any (array['asset','export'])), mime text not null, data bytea not null,
  width integer, height integer, created_at timestamptz not null default now());
alter table public.projects enable row level security; alter table public.files enable row level security;
create policy studio_projects on public.projects for all to anon using (calque_authorized()) with check (calque_authorized());
create policy studio_files on public.files for all to anon using (calque_authorized()) with check (calque_authorized());
grant all on public.projects, public.files to anon;
-- Two of Max's existing projects and one export, as in production.
insert into public.projects (id, name, doc) values ('p_maxancien1', 'Affiche Meridian', '{"schemaVersion":1,"id":"p_maxancien1","name":"Affiche Meridian","preset":null,"canvas":{"width":1080,"height":1080,"background":{"type":"solid","color":"#ffffff"}},"layers":[],"version":0,"createdAt":"2026-12-01T00:00:00.000Z","updatedAt":"2026-12-01T00:00:00.000Z"}'), ('p_maxancien2', 'Flyer Nobody Corp', '{"schemaVersion":1,"id":"p_maxancien2","name":"Flyer Nobody Corp","preset":null,"canvas":{"width":1080,"height":1080,"background":{"type":"solid","color":"#ffffff"}},"layers":[],"version":0,"createdAt":"2026-12-01T00:00:00.000Z","updatedAt":"2026-12-01T00:00:00.000Z"}');
insert into public.files (name, kind, mime, data) values ('p_maxancien1-v3-1x.png', 'export', 'image/png', '\x89504e47');
