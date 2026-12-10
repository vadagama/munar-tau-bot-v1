-- ADR-024, ZAY-03/04: назначение по смене и регистрация заявки.
create table public.access_barrier_shift (
  id uuid primary key default gen_random_uuid(),
  barrier_id uuid not null references public.access_barrier(id),
  is_test boolean not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary_person_id uuid not null references public.person(id),
  reserve_person_id uuid not null references public.person(id),
  unique (barrier_id, is_test, starts_at),
  check (ends_at > starts_at and primary_person_id <> reserve_person_id)
);
create index access_barrier_shift_primary_idx on public.access_barrier_shift(primary_person_id);
create index access_barrier_shift_reserve_idx on public.access_barrier_shift(reserve_person_id);
alter table public.access_barrier_shift enable row level security;
revoke all on public.access_barrier_shift from public, anon, authenticated;

alter table public.access_application
  drop constraint access_application_state_check,
  add constraint access_application_state_check check (state in ('draft', 'new')),
  add column number text unique,
  add column building_id uuid references public.building(id) on delete set null,
  add column barrier_name text,
  add column shift_id uuid references public.access_barrier_shift(id),
  add column assigned_person_id uuid references public.person(id),
  add column reserve_person_id uuid references public.person(id),
  add column rule_version_id uuid references public.time_rule_version(id),
  add column submitted_at timestamptz,
  add column reaction_start_at timestamptz,
  add column reaction_due_at timestamptz,
  add constraint access_application_registration_check check (
    (state = 'draft'
      and num_nonnulls(number, barrier_name, shift_id, assigned_person_id, reserve_person_id,
        rule_version_id, submitted_at, reaction_start_at, reaction_due_at) = 0)
    or
    (state = 'new'
      and num_nonnulls(number, barrier_name, shift_id, assigned_person_id, reserve_person_id,
        rule_version_id, submitted_at, reaction_start_at, reaction_due_at) = 9
      and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at)
  );
create index access_application_building_idx on public.access_application(building_id);
create index access_application_shift_idx on public.access_application(shift_id);
create index access_application_assigned_idx on public.access_application(assigned_person_id);
create index access_application_reserve_idx on public.access_application(reserve_person_id);
create index access_application_regulation_idx on public.access_application(rule_version_id);
create index access_application_reaction_due_idx on public.access_application(reaction_due_at) where state = 'new';

-- Первую версию задаёт сотрудник в «Регламентах», универсального срока нет.
insert into public.time_rule(key) values ('gate_response') on conflict (key) do nothing;
