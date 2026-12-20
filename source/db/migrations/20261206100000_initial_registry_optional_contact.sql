alter table public.person alter column phone_e164 drop not null;
alter table public.premises drop constraint premises_status_check;
alter table public.premises add constraint premises_status_check
  check (status in ('active', 'archived', 'needs_clarification'));
