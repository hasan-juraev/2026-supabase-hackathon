-- DocDrop: delete expired files every minute.
-- Run AFTER both migrations have run and the purge-expired Edge Function is deployed.
-- 1) Replace YOUR-PROJECT-REF.
-- 2) Run in the SQL Editor. The cron secret is generated inside Vault and purge-expired checks it
--    there (check_cron_secret), so it is never copied anywhere by hand.
-- If the two "create extension" lines fail, enable pg_cron and pg_net under Database > Extensions and skip them.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co/functions/v1/purge-expired', 'docdrop_purge_url');
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'docdrop_cron_secret');  -- 256-bit hex

select cron.schedule(
  'docdrop-purge-expired',
  '* * * * *',  -- every minute: good for the demo, hourly is enough in production
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'docdrop_purge_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'docdrop_cron_secret')
    ),
    body    := '{}'::jsonb
  );
  $$
);

-- Check it ran: select * from cron.job_run_details order by start_time desc limit 5;
