-- Enable pg_cron and pg_net in Supabase first.
-- Replace the two placeholders in YOUR SQL Editor only; never commit the secret.
-- These secrets are distinct from the public GitHub Pages endpoint.
select vault.create_secret('https://YOUR-PROJECT.supabase.co/functions/v1/hearthstone-backup', 'hearthstone_backup_url');
select vault.create_secret('YOUR_BACKUP_CRON_KEY', 'hearthstone_backup_cron_key');
select cron.schedule('hearthstone-backup-minute', '* * * * *', $$
 select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='hearthstone_backup_url') || '/internal/tick',
   headers := jsonb_build_object('Content-Type','application/json','X-Backup-Cron-Key',
     (select decrypted_secret from vault.decrypted_secrets where name='hearthstone_backup_cron_key')),
   body := '{}'::jsonb, timeout_milliseconds := 60000
 );
$$);
