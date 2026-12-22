-- ZAY-02/03: параметры фиксированных видов и объекты новых заявок.
create table public.access_application_kind_settings (
  kind text primary key check (kind in ('gate_opening','permanent_vehicle','parking_access','entrance_pass','cleaning')),
  name text check (length(trim(name)) between 1 and 120),
  reaction_seconds integer check (reaction_seconds between 1 and 604800)
);
alter table public.access_application_kind_settings enable row level security;
revoke all on public.access_application_kind_settings from public, anon, authenticated;

alter table public.access_application_assignment
  drop constraint access_application_assignment_kind_check,
  add constraint access_application_assignment_kind_check
    check (kind in ('gate_opening','permanent_vehicle','parking_access','entrance_pass','cleaning'));

alter table public.access_application
  add column target_building_id uuid references public.building(id) on delete set null,
  add column kind_name text,
  drop constraint access_application_kind_check,
  add constraint access_application_kind_check check (
    (kind='gate_opening' and barrier_id is not null and plate_number is not null and arrival_mode is not null and recipient_person_id is null and entrance is null) or
    (kind='permanent_vehicle' and plate_number is not null and arrival_mode is null and recipient_person_id is not null and entrance is null) or
    (kind='parking_access' and barrier_id is null and plate_number is not null and arrival_mode is null and entrance is null) or
    (kind='entrance_pass' and barrier_id is null and plate_number is null and arrival_mode is null and recipient_person_id is not null) or
    (kind='cleaning' and barrier_id is null and plate_number is null and arrival_mode is null and recipient_person_id is null
      and entrance is null and applicant_comment is not null)
  );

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
        or (kind<>'gate_opening' and reserve_escalation
          and num_nonnulls(reserve_person_id,reaction_start_at,reaction_due_at)=3
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at
          and (reserved_at is null or reserved_at >= reaction_due_at))
      ))
  );
