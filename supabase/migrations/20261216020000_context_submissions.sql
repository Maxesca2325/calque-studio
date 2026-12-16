-- Community context submissions for Stak.
-- Apply once in the Supabase SQL editor. Submissions are private: no public table access,
-- only the Calque server may insert through calque_submit_context (x-calque-server check).

create table if not exists private.context_submissions (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254),
  name text,
  country text not null,
  city text,
  language text not null,
  format text not null check (format in ('flyer', 'affiche', 'carrousel', 'autre')),
  sector text,
  context text not null check (char_length(context) between 20 and 4000),
  avoid text,
  example_url text,
  consent boolean not null check (consent = true),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'integrated', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists context_submissions_status_created
  on private.context_submissions (status, created_at desc);
create index if not exists context_submissions_email_created
  on private.context_submissions (lower(email), created_at desc);

create table if not exists private.context_submission_attempts (
  ip_hash bytea not null,
  email_hash bytea not null,
  at timestamptz not null default now()
);
create index if not exists context_submission_attempts_ip
  on private.context_submission_attempts (ip_hash, at desc);
create index if not exists context_submission_attempts_email
  on private.context_submission_attempts (email_hash, at desc);

create or replace function public.calque_submit_context(p_payload jsonb, p_ip text)
returns json
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_payload->>'email', '')));
  v_ip bytea := private.hash(coalesce(p_ip, ''));
  v_email_hash bytea := private.hash(v_email);
  v_id uuid;
begin
  perform private.require_server();

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if coalesce((p_payload->>'consent')::boolean, false) is not true then
    raise exception 'consent_required' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_payload->>'country', ''))) < 2
     or char_length(trim(coalesce(p_payload->>'language', ''))) < 2
     or char_length(trim(coalesce(p_payload->>'context', ''))) not between 20 and 4000
     or coalesce(p_payload->>'format', '') not in ('flyer', 'affiche', 'carrousel', 'autre') then
    raise exception 'invalid_context_submission' using errcode = '22023';
  end if;

  if (select count(*) from private.context_submission_attempts
      where ip_hash = v_ip and at > now() - interval '1 hour') >= 5
     or (select count(*) from private.context_submission_attempts
      where email_hash = v_email_hash and at > now() - interval '1 day') >= 3 then
    raise exception 'rate_limited' using errcode = '53400';
  end if;

  insert into private.context_submission_attempts (ip_hash, email_hash) values (v_ip, v_email_hash);
  delete from private.context_submission_attempts where at < now() - interval '2 days';

  insert into private.context_submissions
    (email, name, country, city, language, format, sector, context, avoid, example_url, consent)
  values (
    v_email,
    nullif(left(trim(coalesce(p_payload->>'name', '')), 100), ''),
    left(trim(p_payload->>'country'), 80),
    nullif(left(trim(coalesce(p_payload->>'city', '')), 80), ''),
    left(trim(p_payload->>'language'), 60),
    p_payload->>'format',
    nullif(left(trim(coalesce(p_payload->>'sector', '')), 100), ''),
    trim(p_payload->>'context'),
    nullif(left(trim(coalesce(p_payload->>'avoid', '')), 1500), ''),
    nullif(left(trim(coalesce(p_payload->>'exampleUrl', '')), 500), ''),
    true
  ) returning id into v_id;

  return json_build_object('id', v_id, 'status', 'pending');
end $$;

revoke all on private.context_submissions, private.context_submission_attempts from public, anon, authenticated;
revoke execute on function public.calque_submit_context(jsonb, text) from public, authenticated;
grant execute on function public.calque_submit_context(jsonb, text) to anon;
