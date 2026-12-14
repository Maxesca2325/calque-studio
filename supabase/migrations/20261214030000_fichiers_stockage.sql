-- Images and exports move out of the database (500 MB on the free plan) into Supabase Storage (1 GB, counted
-- apart). A row of public.files stays for each file: name, kind, mime, owner, size. Its bytes are in the
-- public bucket calque-files at <kind>/<name> once in_storage is true, and data is then null.
-- Reading by exact name stays the permission (calque_file, the public bucket): same rule as before.
-- Private exports (brand kits, client review files) never go to the public bucket: they stay in data.

alter table public.files alter column data drop not null;
alter table public.files add column if not exists size bigint;
alter table public.files add column if not exists in_storage boolean not null default false;
update public.files set size = octet_length(data) where size is null and data is not null;
alter table public.files add constraint files_bytes_somewhere check (data is not null or in_storage);
alter table public.files add constraint files_private_in_db check (not in_storage or name !~ '^(review-|reviewidx-|brandkit-)');

-- (Guarded so the local test database, which has no Storage, takes the migration too.)
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('calque-files', 'calque-files', true, 52428800)
    on conflict (id) do nothing;
  end if;
end $$;

/** 50 MB of images and exports per workspace (Max's workspace has no limit), counted wherever the bytes are. */
create or replace function private.files_quota() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.owner::text is distinct from (select value from private.settings where key = 'owner_workspace')
     and (select coalesce(sum(coalesce(f.size, octet_length(f.data))), 0) from public.files f where f.owner = new.owner)
       + coalesce(new.size, octet_length(new.data), 0) > 50 * 1024 * 1024 then
    raise exception 'quota: this workspace already holds 50 MB of images and exports' using errcode = '53400';
  end if;
  return new;
end $$;

-- Who knows the exact name gets the file: its bytes when they are still in the database, or where it is.
drop function public.calque_file(text, text);
create function public.calque_file(p_name text, p_kind text)
  returns table (mime text, data bytea, in_storage boolean) language sql stable security definer set search_path = '' as $$
  select f.mime, f.data, f.in_storage from public.files f where f.name = p_name and f.kind = p_kind
$$;
revoke execute on function public.calque_file(text, text) from public, authenticated;
grant execute on function public.calque_file(text, text) to anon;

-- The storage function (calque-files) checks that a call comes from the Calque server.
create or replace function public.calque_server_key_ok(p_key text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce(p_key = (select value from private.settings where key = 'server_key'), false)
$$;
revoke execute on function public.calque_server_key_ok(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.calque_server_key_ok(text) to service_role;
  end if;
end $$;
