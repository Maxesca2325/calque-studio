-- Private owner dashboard metrics for Stak.
-- Apply once in the Supabase SQL editor.
-- This RPC returns aggregate counts only. It never returns emails, names,
-- project contents, context text, workspace ids, tokens or IP addresses.
-- Access requires both the Calque server header and Maxime's owner workspace.

create or replace function public.calque_owner_metrics()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_caller uuid;
  v_context json;
begin
  perform private.require_server();

  select nullif(value, '')::uuid into v_owner
    from private.settings
   where key = 'owner_workspace';

  v_caller := public.calque_workspace();
  if v_owner is null or v_caller is distinct from v_owner then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if to_regclass('private.context_submissions') is null then
    v_context := json_build_object(
      'available', false,
      'total', 0,
      'pending', 0,
      'reviewed', 0,
      'integrated', 0,
      'rejected', 0,
      'new7d', 0,
      'countries', 0,
      'languages', 0,
      'formats', json_build_object('flyer', 0, 'affiche', 0, 'carrousel', 0, 'autre', 0)
    );
  else
    execute $sql$
      select json_build_object(
        'available', true,
        'total', count(*),
        'pending', count(*) filter (where status = 'pending'),
        'reviewed', count(*) filter (where status = 'reviewed'),
        'integrated', count(*) filter (where status = 'integrated'),
        'rejected', count(*) filter (where status = 'rejected'),
        'new7d', count(*) filter (where created_at >= now() - interval '7 days'),
        'countries', count(distinct lower(country)),
        'languages', count(distinct lower(language)),
        'formats', json_build_object(
          'flyer', count(*) filter (where format = 'flyer'),
          'affiche', count(*) filter (where format = 'affiche'),
          'carrousel', count(*) filter (where format = 'carrousel'),
          'autre', count(*) filter (where format = 'autre')
        )
      )
      from private.context_submissions
    $sql$ into v_context;
  end if;

  return json_build_object(
    'generatedAt', now(),
    'visitors', json_build_object(
      'totalWorkspaces', (select count(*) from private.workspaces where id <> v_owner),
      'new24h', (select count(*) from private.workspaces where id <> v_owner and created_at >= now() - interval '24 hours'),
      'new7d', (select count(*) from private.workspaces where id <> v_owner and created_at >= now() - interval '7 days'),
      'new30d', (select count(*) from private.workspaces where id <> v_owner and created_at >= now() - interval '30 days'),
      'active24h', (select count(*) from private.workspaces where id <> v_owner and last_seen_at >= now() - interval '24 hours'),
      'active7d', (select count(*) from private.workspaces where id <> v_owner and last_seen_at >= now() - interval '7 days'),
      'active30d', (select count(*) from private.workspaces where id <> v_owner and last_seen_at >= now() - interval '30 days'),
      'googleLinked', (select count(*) from private.workspaces where id <> v_owner and google_sub is not null)
    ),
    'usage', json_build_object(
      'workspacesWithProjects', (select count(distinct owner) from public.projects where owner <> v_owner),
      'workspacesWithExports', (select count(distinct owner) from public.files where owner <> v_owner and kind = 'export'),
      'workspacesWithAi', (
        select count(distinct workspace_id)
          from private.tokens
         where workspace_id is not null
           and workspace_id <> v_owner
           and ((kind = 'key' and coalesce(label, '') = 'IA') or kind = 'access')
           and (expires_at is null or expires_at > now())
      ),
      'projects', (select count(*) from public.projects where owner <> v_owner),
      'projectsActive7d', (select count(*) from public.projects where owner <> v_owner and updated_at >= now() - interval '7 days'),
      'projectsActive30d', (select count(*) from public.projects where owner <> v_owner and updated_at >= now() - interval '30 days'),
      'exports', (select count(*) from public.files where owner <> v_owner and kind = 'export'),
      'assets', (select count(*) from public.files where owner <> v_owner and kind = 'asset'),
      'storageBytes', (
        select coalesce(sum(coalesce(size, octet_length(data), 0)), 0)
          from public.files
         where owner <> v_owner
      )
    ),
    'ai', json_build_object(
      'keys', (
        select count(*) from private.tokens
         where workspace_id is not null and workspace_id <> v_owner
           and kind = 'key' and coalesce(label, '') = 'IA'
      ),
      'oauthTokens', (
        select count(*) from private.tokens
         where workspace_id is not null and workspace_id <> v_owner
           and kind = 'access' and (expires_at is null or expires_at > now())
      ),
      'oauthClients', (select count(*) from private.oauth_clients),
      'workspaces', (
        select count(distinct workspace_id)
          from private.tokens
         where workspace_id is not null
           and workspace_id <> v_owner
           and ((kind = 'key' and coalesce(label, '') = 'IA') or kind = 'access')
           and (expires_at is null or expires_at > now())
      )
    ),
    'context', v_context,
    'series', coalesce((
      select json_agg(row_to_json(s) order by s.day)
        from (
          select
            d::date as day,
            (select count(*) from private.workspaces w
              where w.id <> v_owner and w.created_at >= d and w.created_at < d + interval '1 day') as "newWorkspaces",
            (select count(*) from public.projects p
              where p.owner <> v_owner and p.updated_at >= d and p.updated_at < d + interval '1 day') as "projectsUpdated"
          from generate_series(
            date_trunc('day', now()) - interval '13 days',
            date_trunc('day', now()),
            interval '1 day'
          ) as d
        ) s
    ), '[]'::json)
  );
end
$$;

revoke execute on function public.calque_owner_metrics() from public, authenticated;
grant execute on function public.calque_owner_metrics() to anon;
