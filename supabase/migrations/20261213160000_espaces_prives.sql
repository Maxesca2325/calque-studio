-- Calque Studio: one private workspace per person, created automatically (no sign-up).
--
-- Every row of projects and files now has an owner workspace. Row-level security only lets a request
-- see the rows of the workspace its key belongs to. The key travels in the x-calque-key header and only
-- its SHA-256 is stored. The old studio password (x-studio-key) keeps working and opens Max's workspace,
-- which receives every project and file that existed before this migration.
--
-- Calls that create workspaces, hand out OAuth tokens or link a Google account are reserved to the
-- Calque server: they check the x-calque-server header against private.settings 'server_key'.
-- That secret is not in this file: at deploy time, insert it into private.settings and give the same
-- value to the server as CALQUE_SERVER_KEY.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

-- ------------------------------------------------------------------ tables

create table private.workspaces (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  google_sub text unique,
  google_email text
);

create table private.tokens (
  hash bytea primary key,
  workspace_id uuid references private.workspaces (id) on delete cascade,
  -- key: permanent key (browser, AI without OAuth); access/refresh: OAuth; link: opens the editor from an AI's answer;
  -- code: OAuth authorization code; state: Google sign-in in progress (workspace may be null).
  kind text not null check (kind in ('key', 'access', 'refresh', 'link', 'code', 'state')),
  client_id text,
  redirect_uri text,
  code_challenge text,
  label text,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
create index tokens_workspace on private.tokens (workspace_id);

create table private.oauth_clients (
  client_id text primary key,
  client_name text,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

create table private.signups (ip_hash bytea not null, at timestamptz not null default now());
create index signups_ip on private.signups (ip_hash, at);

-- ------------------------------------------------------------------ who is calling

create or replace function private.hash(t text) returns bytea
  language sql immutable set search_path = '' as $$ select extensions.digest(t, 'sha256') $$;

create or replace function private.header(name text) returns text
  language sql stable set search_path = '' as $$
  select nullif(current_setting('request.headers', true)::json ->> name, '')
$$;

/** The workspace of this request: its x-calque-key, or Max's workspace for the old studio password. */
create or replace function public.calque_workspace() returns uuid
  language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select t.workspace_id from private.tokens t
      where t.hash = private.hash(private.header('x-calque-key'))
        and t.kind in ('key', 'access')
        and (t.expires_at is null or t.expires_at > now())),
    (select s.value::uuid from private.settings s
      where s.key = 'owner_workspace' and public.calque_authorized()));
$$;

create or replace function private.is_server() returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce(private.header('x-calque-server') = (select value from private.settings where key = 'server_key'), false)
$$;

create or replace function private.require_server() returns void
  language plpgsql stable set search_path = '' as $$
begin
  if not private.is_server() then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

/** A new random secret for workspace ws; only its hash is kept. */
create or replace function private.new_token(ws uuid, k text, ttl interval,
  p_client text default null, p_redirect text default null, p_challenge text default null, p_label text default null)
  returns text language plpgsql volatile security definer set search_path = '' as $$
declare secret text := 'cq_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
begin
  insert into private.tokens (hash, workspace_id, kind, client_id, redirect_uri, code_challenge, label, expires_at)
  values (private.hash(secret), ws, k, p_client, p_redirect, p_challenge, p_label, case when ttl is null then null else now() + ttl end);
  return secret;
end $$;

-- ------------------------------------------------------------------ Max keeps everything that exists today

alter table public.projects add column owner uuid references private.workspaces (id) on delete cascade;
alter table public.files add column owner uuid references private.workspaces (id) on delete cascade;

do $$
declare ws uuid;
begin
  insert into private.workspaces default values returning id into ws;
  insert into private.settings (key, value) values ('owner_workspace', ws::text);
  update public.projects set owner = ws where owner is null;
  update public.files set owner = ws where owner is null;
end $$;

alter table public.projects alter column owner set not null;
alter table public.files alter column owner set not null;
alter table public.projects alter column owner set default public.calque_workspace();
alter table public.files alter column owner set default public.calque_workspace();
create index projects_owner on public.projects (owner, updated_at desc);
create index files_owner on public.files (owner);

-- ------------------------------------------------------------------ row-level security

drop policy if exists studio_projects on public.projects;
drop policy if exists studio_files on public.files;

create policy owner_projects on public.projects for all to anon
  using (owner = (select public.calque_workspace()))
  with check (owner = (select public.calque_workspace()));
create policy owner_files on public.files for all to anon
  using (owner = (select public.calque_workspace()))
  with check (owner = (select public.calque_workspace()));

-- PostgREST never sends these, but nothing should bypass the policies.
revoke truncate, references, trigger on public.projects, public.files from anon, authenticated;
revoke all on public.projects, public.files from authenticated;

/** 50 MB of images and exports per workspace (Max's workspace has no limit). */
create or replace function private.files_quota() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.owner::text is distinct from (select value from private.settings where key = 'owner_workspace')
     and (select coalesce(sum(octet_length(f.data)), 0) from public.files f where f.owner = new.owner) + octet_length(new.data) > 50 * 1024 * 1024 then
    raise exception 'quota: this workspace already holds 50 MB of images and exports' using errcode = '53400';
  end if;
  return new;
end $$;
create trigger files_quota before insert on public.files for each row execute function private.files_quota();

-- ------------------------------------------------------------------ files: whoever knows the exact name can read it

/**
 * Images are shown with plain <img> tags and export links are opened by AIs without headers: knowing the
 * exact name is the permission. New names carry 128 random bits (exports) or a hash salted with the
 * workspace id (images), so they cannot be guessed. Listing and writing stay owner-only (policies above).
 */
create or replace function public.calque_file(p_name text, p_kind text)
  returns table (mime text, data bytea) language sql stable security definer set search_path = '' as $$
  select f.mime, f.data from public.files f where f.name = p_name and f.kind = p_kind
$$;

-- ------------------------------------------------------------------ workspace calls (need a valid key)

create or replace function public.calque_whoami() returns json
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid := public.calque_workspace(); w private.workspaces;
begin
  if ws is null then return null; end if;
  update private.workspaces set last_seen_at = now() where id = ws and last_seen_at < now() - interval '1 hour';
  select * into w from private.workspaces where id = ws;
  return json_build_object('workspace', ws, 'google', w.google_email is not null,
    'googleEmail', w.google_email, 'createdAt', w.created_at,
    'owner', ws::text = (select value from private.settings where key = 'owner_workspace'));
end $$;

/** A permanent key of the caller's workspace (for an AI that cannot sign in with OAuth). */
create or replace function public.calque_new_key(p_label text default null) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid := public.calque_workspace();
begin
  if ws is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  return private.new_token(ws, 'key', null, p_label := left(p_label, 80));
end $$;

/** A link that opens the caller's workspace in a browser, for 24 hours. */
create or replace function public.calque_new_link() returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid := public.calque_workspace();
begin
  if ws is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  return private.new_token(ws, 'link', interval '24 hours');
end $$;

/** Turns an editor link into a browser key of the same workspace. */
create or replace function public.calque_open_link(p_link text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from private.tokens
   where hash = private.hash(p_link) and kind = 'link' and expires_at > now();
  if ws is null then return null; end if;
  return private.new_token(ws, 'key', null, p_label := 'navigateur');
end $$;

/** Signs the caller's key out (browser "forget this device"). */
create or replace function public.calque_forget_key() returns void
  language sql volatile security definer set search_path = '' as $$
  delete from private.tokens where hash = private.hash(private.header('x-calque-key')) and kind in ('key', 'access')
$$;

-- ------------------------------------------------------------------ server-only calls

/** A new empty workspace. At most 60 new workspaces per IP address and hour. */
create or replace function private.create_workspace(p_ip text) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid; ip bytea := private.hash(coalesce(p_ip, ''));
begin
  if (select count(*) from private.signups where ip_hash = ip and at > now() - interval '1 hour') >= 60 then
    raise exception 'rate_limited' using errcode = '53400';
  end if;
  insert into private.signups (ip_hash) values (ip);
  delete from private.signups where at < now() - interval '1 day';
  insert into private.workspaces default values returning id into ws;
  return ws;
end $$;

/** A new workspace and its first browser key. */
create or replace function public.calque_new_workspace(p_ip text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_server();
  return private.new_token(private.create_workspace(p_ip), 'key', null, p_label := 'navigateur');
end $$;

create or replace function public.calque_oauth_register(p_name text, p_redirect_uris text[]) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare id text := 'cqc_' || encode(extensions.gen_random_bytes(16), 'hex');
begin
  perform private.require_server();
  insert into private.oauth_clients (client_id, client_name, redirect_uris) values (id, left(p_name, 100), p_redirect_uris);
  return id;
end $$;

create or replace function public.calque_oauth_client(p_client text) returns json
  language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_server();
  return (select json_build_object('client_id', client_id, 'client_name', client_name, 'redirect_uris', redirect_uris)
            from private.oauth_clients where client_id = p_client);
end $$;

/**
 * Authorization code for an AI. p_key is the browser's own key when the person already has a workspace
 * on this device; otherwise a new workspace is made (p_ip for the rate limit).
 */
create or replace function public.calque_oauth_code(p_client text, p_redirect text, p_challenge text, p_key text, p_ip text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare ws uuid;
begin
  perform private.require_server();
  if not exists (select 1 from private.oauth_clients where client_id = p_client and p_redirect = any (redirect_uris)) then
    raise exception 'invalid_client' using errcode = '22023';
  end if;
  if p_key is not null then
    select workspace_id into ws from private.tokens where hash = private.hash(p_key) and kind = 'key';
    if ws is null then raise exception 'invalid_key' using errcode = '22023'; end if;
  else
    ws := private.create_workspace(p_ip);
  end if;
  return private.new_token(ws, 'code', interval '10 minutes', p_client, p_redirect, p_challenge);
end $$;

create or replace function private.issue(ws uuid, p_client text) returns json
  language plpgsql volatile security definer set search_path = '' as $$
begin
  return json_build_object(
    'access_token', private.new_token(ws, 'access', interval '1 day', p_client),
    'token_type', 'Bearer', 'expires_in', 86400,
    'refresh_token', private.new_token(ws, 'refresh', interval '180 days', p_client),
    'scope', 'calque');
end $$;

/** Code + PKCE verifier → access and refresh tokens. The code works once. */
create or replace function public.calque_oauth_token(p_code text, p_client text, p_redirect text, p_verifier text) returns json
  language plpgsql volatile security definer set search_path = '' as $$
declare t private.tokens;
begin
  perform private.require_server();
  delete from private.tokens where hash = private.hash(p_code) and kind = 'code' returning * into t;
  if t.hash is null or t.expires_at < now() or t.client_id <> p_client or t.redirect_uri <> p_redirect
     or t.code_challenge <> rtrim(translate(encode(extensions.digest(coalesce(p_verifier, ''), 'sha256'), 'base64'), '+/', '-_'), '=') then
    return null;
  end if;
  return private.issue(t.workspace_id, p_client);
end $$;

/** Refresh token → new pair; the old refresh token stops working. */
create or replace function public.calque_oauth_refresh(p_refresh text, p_client text) returns json
  language plpgsql volatile security definer set search_path = '' as $$
declare t private.tokens;
begin
  perform private.require_server();
  delete from private.tokens where hash = private.hash(p_refresh) and kind = 'refresh' returning * into t;
  if t.hash is null or t.expires_at < now() or t.client_id <> p_client then return null; end if;
  delete from private.tokens where kind in ('access', 'code', 'link', 'state') and expires_at < now() - interval '1 day';
  return private.issue(t.workspace_id, p_client);
end $$;

-- ------------------------------------------------------------------ Google ("Garder mes projets")

/** Starts a Google sign-in: remembers the caller's workspace (may be none) for 15 minutes. */
create or replace function public.calque_google_state() returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_server();
  return private.new_token(public.calque_workspace(), 'state', interval '15 minutes');
end $$;

/**
 * Called by the server once Google has confirmed the account (sub). Returns a browser key of the
 * workspace the person ends up in:
 * - no workspace has this Google account yet: the current workspace is linked to it (or a new one is made);
 * - another workspace already has it: the current, unlinked workspace is merged into it (projects, files and
 *   connected AIs move over), so nothing is lost;
 * - the current workspace is linked to another Google account: the person just switches.
 */
create or replace function public.calque_google_link(p_state text, p_sub text, p_email text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare st private.tokens; cur private.workspaces; target uuid;
begin
  perform private.require_server();
  delete from private.tokens where hash = private.hash(p_state) and kind = 'state' returning * into st;
  if st.hash is null or st.expires_at < now() or coalesce(p_sub, '') = '' then return null; end if;
  select * into cur from private.workspaces where id = st.workspace_id;
  select id into target from private.workspaces where google_sub = p_sub;

  if target is null then
    if cur.id is not null and cur.google_sub is null then
      update private.workspaces set google_sub = p_sub, google_email = p_email where id = cur.id;
      target := cur.id;
    else
      insert into private.workspaces (google_sub, google_email) values (p_sub, p_email) returning id into target;
    end if;
  elsif cur.id is not null and cur.id <> target and cur.google_sub is null then
    update public.projects set owner = target where owner = cur.id;
    update public.files set owner = target where owner = cur.id;
    update private.tokens set workspace_id = target where workspace_id = cur.id;
    update private.settings set value = target::text where key = 'owner_workspace' and value = cur.id::text;
    delete from private.workspaces where id = cur.id;
  end if;
  update private.workspaces set google_email = p_email where id = target;
  return private.new_token(target, 'key', null, p_label := 'navigateur');
end $$;

-- ------------------------------------------------------------------ who may call what

revoke all on all functions in schema private from public, anon, authenticated;
revoke execute on function public.calque_workspace(), public.calque_file(text, text), public.calque_whoami(),
  public.calque_new_key(text), public.calque_new_link(), public.calque_open_link(text), public.calque_forget_key(),
  public.calque_new_workspace(text), public.calque_oauth_register(text, text[]), public.calque_oauth_client(text),
  public.calque_oauth_code(text, text, text, text, text), public.calque_oauth_token(text, text, text, text),
  public.calque_oauth_refresh(text, text), public.calque_google_state(), public.calque_google_link(text, text, text)
  from public, authenticated;
grant execute on function public.calque_workspace(), public.calque_file(text, text), public.calque_whoami(),
  public.calque_new_key(text), public.calque_new_link(), public.calque_open_link(text), public.calque_forget_key(),
  public.calque_new_workspace(text), public.calque_oauth_register(text, text[]), public.calque_oauth_client(text),
  public.calque_oauth_code(text, text, text, text, text), public.calque_oauth_token(text, text, text, text),
  public.calque_oauth_refresh(text, text), public.calque_google_state(), public.calque_google_link(text, text, text)
  to anon;
-- calque_authorized() is still used for Max's old password; nobody needs to call it directly.
revoke execute on function public.calque_authorized() from public, anon, authenticated;
