-- ZAY-04/05: история переписки и версии результата.
alter table public.access_application
  add column clarification_state text check(clarification_state in ('in_work','rework')),
  add column cancellation_requested boolean not null default false,
  add column result_version integer not null default 0 check(result_version>=0),
  drop constraint access_application_state_check,
  add constraint access_application_state_check check(state in (
    'draft','new','in_work','need_clarification','awaiting_confirmation','rework','closed','canceled','rejected'
  )),
  drop constraint access_application_registration_check,
  add constraint access_application_registration_check check (
    (state = 'draft' and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,
       rule_version_id,submitted_at,reaction_start_at,reaction_due_at,reserved_at,accepted_at)=0)
    or
    (state <> 'draft' and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,
       rule_version_id,submitted_at,reaction_start_at,reaction_due_at)=9
      and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at
      and (state not in ('in_work','need_clarification','awaiting_confirmation','rework','closed') or accepted_at is not null)
      and (reserved_at is null or reserved_at >= reaction_due_at))
  );

create table public.access_application_message (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.access_application(id),
  author_person_id uuid not null references public.person(id),
  action text not null,
  text text not null,
  result_version integer,
  gate_outcome text check(gate_outcome in ('opened','not_opened')),
  gate_opened_at timestamptz,
  check ((gate_outcome is not distinct from 'opened') = (gate_opened_at is not null)),
  check (length(trim(text)) between 1 and 10000 or (text='' and gate_outcome is not distinct from 'opened')),
  created_at timestamptz not null default clock_timestamp()
);
create index access_application_message_order_idx on public.access_application_message(application_id,created_at,id);
create index access_application_message_author_idx on public.access_application_message(author_person_id);
alter table public.access_application_message enable row level security;
revoke all on public.access_application_message from public, anon, authenticated;
