-- ZAY-02/05: приложение связано с заявкой и использует закрытый бакет файлов.
alter table public.attachment add column access_application_id uuid references public.access_application(id);
alter table public.attachment drop constraint attachment_owner_type_check;
alter table public.attachment add constraint attachment_owner_type_check
  check (owner_type in ('message','request','task','document','initiative','publication','access_application'));
alter table public.attachment drop constraint attachment_task_owner_check;
alter table public.attachment add constraint attachment_task_owner_check check (
  (owner_type = 'task' and task_id is not null and owner_id = task_id and request_id is null and bucket = 'internal') or
  (owner_type in ('document','initiative') and task_id is null and task_report_id is null and request_id is null) or
  (owner_type in ('publication','access_application') and task_id is null and task_report_id is null and request_id is null and bucket = 'resident') or
  (owner_type in ('request','message') and task_id is null and task_report_id is null and request_id is not null)
);
alter table public.attachment add constraint attachment_access_application_check check (
  (owner_type = 'access_application' and access_application_id is not null and owner_id = access_application_id) or
  (owner_type <> 'access_application' and access_application_id is null)
);
create index attachment_access_application_idx on public.attachment(access_application_id) where access_application_id is not null;
