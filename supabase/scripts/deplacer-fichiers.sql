-- Move the files still held in the database into the bucket, 10 per call to the calque-files function.
-- Run after the migration 20261214030000, the function deployment and the server update. Run it again
-- until nothing is left; each file is copied, checked, and only then emptied in the database.
create extension if not exists pg_net with schema extensions;

select net.http_post(
  url := 'https://qtbkxxgaxzijyhjqyorc.supabase.co/functions/v1/calque-files/move',
  headers := jsonb_build_object('content-type', 'application/json',
    'x-calque-server', (select value from private.settings where key = 'server_key')),
  body := jsonb_build_object('names', b.names),
  timeout_milliseconds := 120000
)
from (
  select array_agg(name) as names
  from (
    select name, (row_number() over (order by name) - 1) / 10 as batch
    from public.files
    where not in_storage and data is not null and name !~ '^(review-|reviewidx-|brandkit-)'
    order by name
    limit 100
  ) f
  group by batch
) b;

-- Results: select id, status_code, left(content, 300) from net._http_response order by id desc limit 20;
-- What is left:  select count(*), pg_size_pretty(sum(size)) from public.files where not in_storage;
-- Then give the space back: vacuum full public.files;
