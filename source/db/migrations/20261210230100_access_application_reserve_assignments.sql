-- ZAY-03: по одному назначению для каждого вида заявки и среды.
alter table public.access_application_assignment
  drop constraint access_application_assignment_kind_check,
  add constraint access_application_assignment_kind_check
    check (kind in ('gate_opening', 'permanent_vehicle', 'entrance_pass', 'parking_access')),
  add column reserve_person_id uuid references public.person(id),
  add constraint access_application_assignment_distinct_staff
    check (reserve_person_id <> person_id),
  add constraint access_application_assignment_gate_reserve
    check (kind <> 'gate_opening' or reserve_person_id is not null);

-- Однозначное назначение переносится для каждой среды. Старые смены сохраняются в истории.
with pairs as (
  select distinct s.is_test,s.primary_person_id,s.reserve_person_id
  from public.access_barrier_shift s join public.access_barrier b on b.id=s.barrier_id
  where b.active and s.ends_at > now()
), unique_pairs as (
  select pairs.*, count(*) over (partition by is_test) as pair_count from pairs
)
insert into public.access_application_assignment(kind,is_test,person_id,reserve_person_id)
select 'gate_opening',is_test,primary_person_id,reserve_person_id from unique_pairs where pair_count=1
on conflict (kind,is_test) do nothing;

-- Настраиваемый вид наследует ограничения и обработчики базового сценария.
create table public.access_application_variant (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null check (kind in ('gate_opening','permanent_vehicle','parking_access','entrance_pass')),
  is_test boolean not null,
  person_id uuid not null references public.person(id),
  reserve_person_id uuid not null references public.person(id) check (reserve_person_id <> person_id),
  barrier_ids uuid[] not null default '{}',
  building_ids uuid[] not null default '{}',
  premises_ids uuid[] not null default '{}',
  comment_mode text not null default 'hidden' check (comment_mode in ('hidden','optional','required')),
  track_mode text not null default 'optional' check (track_mode in ('hidden','optional','required')),
  reaction_minutes integer check (reaction_minutes between 1 and 1440),
  advance_minutes integer check (advance_minutes between 0 and 1440),
  archived_at timestamptz
);
alter table public.access_application_variant enable row level security;
revoke all on public.access_application_variant from public, anon, authenticated;

alter table public.access_application
  add column variant_id uuid references public.access_application_variant(id),
  add column variant_name text,
  add column applicant_comment text,
  add column reserve_escalation boolean not null default false;

-- Старые shift_id сохраняются. Новые заявки фиксируют назначение и срок напрямую.
alter table public.access_application
  drop constraint access_application_registration_check,
  add constraint access_application_registration_check check (
    (state = 'draft' and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,
       rule_version_id,submitted_at,reaction_start_at,reaction_due_at,reserved_at,accepted_at)=0)
    or
    (state <> 'draft' and num_nonnulls(number,assigned_person_id,submitted_at)=3
      and (state not in ('in_work','need_clarification','awaiting_confirmation','rework','closed') or accepted_at is not null)
      and (
        (kind='gate_opening' and num_nonnulls(barrier_name,reserve_person_id,reaction_start_at,reaction_due_at)=4
          and (rule_version_id is not null or reserve_escalation)
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at and (reserved_at is null or reserved_at >= reaction_due_at))
        or
        (kind='entrance_pass' and num_nonnulls(rule_version_id,reaction_start_at,reaction_due_at)=3
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at)
        or (kind in ('permanent_vehicle','parking_access') and num_nonnulls(rule_version_id,reaction_start_at,reaction_due_at)=0)
        or (kind<>'gate_opening' and variant_id is not null and reserve_escalation
          and num_nonnulls(reserve_person_id,reaction_start_at,reaction_due_at)=3
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at
          and (reserved_at is null or reserved_at >= reaction_due_at))
      ))
  );

drop index public.access_application_reaction_due_idx;
create index access_application_reaction_due_idx on public.access_application(reaction_due_at)
  where (kind='gate_opening' or reserve_escalation) and state='new' and reserved_at is null and not manual_after_expiry;
create or replace function public.gate_attention_pending() returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1 from public.access_application
      where (kind='gate_opening' or reserve_escalation) and state='new' and reserved_at is null
        and not manual_after_expiry and reaction_due_at <= now()
  )
$$;
