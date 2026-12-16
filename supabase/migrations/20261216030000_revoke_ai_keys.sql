-- Revoke AI workspace keys by label without touching the current browser key.
-- Apply once in the Supabase SQL editor.
create or replace function public.calque_revoke_keys(p_label text default 'IA')
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  ws uuid := public.calque_workspace();
  current_hash bytea := private.hash(private.header('x-calque-key'));
  removed integer;
begin
  if ws is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  delete from private.tokens
   where workspace_id = ws
     and kind = 'key'
     and coalesce(label, '') = coalesce(p_label, 'IA')
     and hash is distinct from current_hash;
  get diagnostics removed = row_count;
  return removed;
end $$;

revoke execute on function public.calque_revoke_keys(text) from public, authenticated;
grant execute on function public.calque_revoke_keys(text) to anon;
