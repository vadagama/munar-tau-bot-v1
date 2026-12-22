alter table public.attachment
  drop constraint attachment_discarded_initiative,
  add constraint attachment_discarded_draft check (
    discarded_at is null
    or owner_type = 'initiative'
    or (owner_type = 'task' and task_report_id is null)
  );
