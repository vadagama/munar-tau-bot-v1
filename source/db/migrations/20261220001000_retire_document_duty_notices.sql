-- Сохраняем историю и прекращаем доставку оставшихся напоминаний снятого процесса.
update public.outbox set processed_at = now()
where processed_at is null and dedup_key like 'document-obligation:%';

update public.notification set state = 'canceled', lease_token = null
where state in ('queued', 'sending') and dedup_key like 'document-obligation:%';

update public.notification_digest_item set consumed_at = now()
where consumed_at is null and dedup_key like 'document-obligation:%';
