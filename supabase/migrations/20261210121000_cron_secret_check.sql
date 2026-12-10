-- DocDrop: purge-expired checks the cron header against Vault, so no secret is copied by hand.
-- The cron job (supabase/cron.sql) sends the Vault secret 'docdrop_cron_secret' as x-cron-secret,
-- and purge-expired passes it here. Service role only.

create or replace function public.check_cron_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from vault.decrypted_secrets s
    where s.name = 'docdrop_cron_secret'
      and s.decrypted_secret = p_secret
  );
$$;

revoke execute on function public.check_cron_secret(text) from public, anon, authenticated;
grant  execute on function public.check_cron_secret(text) to service_role;
