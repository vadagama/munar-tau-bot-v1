-- ZAY-02/03: отдельные формы постоянного проезда, подъезда и паркинга.
alter table public.access_application
  alter column barrier_id drop not null,
  alter column plate_number drop not null,
  alter column arrival_mode drop not null,
  add column recipient_person_id uuid references public.person(id),
  add column recipient_name text,
  add column entrance text,
  add column manual_after_expiry boolean not null default false,
  drop constraint access_application_kind_check,
  add constraint access_application_kind_check check (
    (kind='gate_opening' and barrier_id is not null and plate_number is not null and arrival_mode is not null and recipient_person_id is null and entrance is null) or
    (kind='permanent_vehicle' and barrier_id is null and plate_number is not null and arrival_mode is null and recipient_person_id is not null and entrance is null) or
    (kind='parking_access' and barrier_id is null and plate_number is not null and arrival_mode is null and recipient_person_id is null and entrance is null) or
    (kind='entrance_pass' and barrier_id is null and plate_number is null and arrival_mode is null and recipient_person_id is not null and entrance is not null)
  ),
  drop constraint access_application_registration_check,
  add constraint access_application_registration_check check (
    (state = 'draft' and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,
       rule_version_id,submitted_at,reaction_start_at,reaction_due_at,reserved_at,accepted_at)=0)
    or
    (state <> 'draft' and num_nonnulls(number,assigned_person_id,submitted_at)=3
      and (state not in ('in_work','need_clarification','awaiting_confirmation','rework','closed') or accepted_at is not null)
      and (
        (kind='gate_opening' and num_nonnulls(barrier_name,shift_id,reserve_person_id,rule_version_id,reaction_start_at,reaction_due_at)=6
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at and (reserved_at is null or reserved_at >= reaction_due_at))
        or
        (kind='entrance_pass' and num_nonnulls(rule_version_id,reaction_start_at,reaction_due_at)=3
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at)
        or (kind in ('permanent_vehicle','parking_access') and num_nonnulls(rule_version_id,reaction_start_at,reaction_due_at)=0)
      ))
  );
create index access_application_recipient_idx on public.access_application(recipient_person_id) where recipient_person_id is not null;
alter table public.attachment drop constraint attachment_discarded_draft;
alter table public.attachment add constraint attachment_discarded_draft check (
  discarded_at is null or owner_type in ('initiative','access_application')
  or (owner_type='task' and task_report_id is null)
);

create table public.access_application_assignment (
  kind text not null check (kind in ('permanent_vehicle','entrance_pass','parking_access')),
  is_test boolean not null,
  person_id uuid not null references public.person(id),
  primary key (kind,is_test)
);
create index access_application_assignment_person_idx on public.access_application_assignment(person_id);
alter table public.access_application_assignment enable row level security;
revoke all on public.access_application_assignment from public, anon, authenticated;

insert into public.time_rule(key) values ('entrance_pass_issue') on conflict (key) do nothing;
insert into public.time_rule_version(rule_id,version,params)
select id,1,'{"hours":24,"clock":"calendar"}'::jsonb from public.time_rule where key='entrance_pass_issue'
on conflict (rule_id,version) do nothing;

drop index public.access_application_reaction_due_idx;
create index access_application_reaction_due_idx on public.access_application(reaction_due_at)
  where kind='gate_opening' and state='new' and reserved_at is null and not manual_after_expiry;
create or replace function public.gate_attention_pending() returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1 from public.access_application
      where kind='gate_opening' and state='new' and reserved_at is null and not manual_after_expiry and reaction_due_at <= now()
  )
$$;
