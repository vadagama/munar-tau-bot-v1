-- psql -v jobs_url='https://<PROJECT_REF>.supabase.co/functions/v1/jobs' -f setup-access-application-tick.sql
-- Выполнять в среде, где уже настроены pg_cron, pg_net и Vault для jobs.
select cron.schedule(
  'access-applications-fast-tick',
  '2 seconds',
  format($job$
    select net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_service_jwt'),
        'x-jobs-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_call_secret'),
        'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb, timeout_milliseconds := 15000
    )
    where public.gate_attention_pending()
       or exists(select 1 from public.outbox where event_type='notification.requested' and processed_at is null
          and attempts<5 and next_attempt_at<=now() and payload->>'type'='access_application')
       or exists(select 1 from public.notification where event_type='access_application' and state='queued'
          and next_attempt_at<=now());
  $job$, :'jobs_url' || '?lane=access-applications')
);
