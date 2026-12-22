-- Удалённые черновики сохраняются для журнала и связанных материалов.
alter table public.publication drop constraint publication_state_check;
alter table public.publication add constraint publication_state_check
  check (state in ('draft', 'pending_approval', 'scheduled', 'published', 'archived', 'deleted'));
