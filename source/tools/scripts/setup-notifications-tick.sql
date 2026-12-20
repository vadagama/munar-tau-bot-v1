-- Демостенд с активным минутным jobs-tick. Переиспользуем его команду и Vault.
do $setup$
declare
  fast_tick_id bigint;
begin
  select jobid into strict fast_tick_id
  from cron.job
  where jobname = 'notifications-fast-tick' and active;
  perform 1 from cron.job where jobname = 'jobs-tick' and active;
  if not found then
    raise exception 'Active jobs-tick is required';
  end if;

  perform cron.alter_job(fast_tick_id, command := $job$
    do $tick$
    declare
      dispatch text;
    begin
      if exists (
        select 1 from public.outbox
        where event_type = 'notification.requested'
          and processed_at is null
          and attempts < 5
          and next_attempt_at <= now()
      ) or exists (
        select 1 from public.notification
        where channel = 'telegram' and state = 'queued'
          and next_attempt_at <= now()
      ) or exists (
        select 1 from public.request_upload_job
        where (state = 'queued' or (state = 'processing' and lease_until < now()))
          and attempts < 3
      ) then
        select command into dispatch from cron.job where jobname = 'jobs-tick' and active;
        if dispatch is not null then
          execute dispatch;
        end if;
      end if;
    end $tick$;
  $job$);
end $setup$;
