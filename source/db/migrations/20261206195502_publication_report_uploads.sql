-- PUB-01: файлы самостоятельного отчёта хранятся в закрытом бакете.
alter table public.attachment drop constraint attachment_owner_type_check;
alter table public.attachment add constraint attachment_owner_type_check
  check (owner_type in ('message', 'request', 'task', 'document', 'initiative', 'publication'));

alter table public.attachment drop constraint attachment_task_owner_check;
alter table public.attachment add constraint attachment_task_owner_check check (
  (owner_type = 'task' and task_id is not null and owner_id = task_id and request_id is null and bucket = 'internal') or
  (owner_type in ('document', 'initiative') and task_id is null and task_report_id is null and request_id is null) or
  (owner_type = 'publication' and task_id is null and task_report_id is null and request_id is null and bucket = 'resident') or
  (owner_type in ('request', 'message') and task_id is null and task_report_id is null and request_id is not null)
);
