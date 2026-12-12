-- ZAY-03: срок обработки хранится отдельно от срока реакции дежурного.
alter table public.access_application
  add column processing_rule_version_id uuid references public.time_rule_version(id),
  add column processing_due_at timestamptz,
  add constraint access_application_processing_check check (
    num_nonnulls(processing_rule_version_id,processing_due_at)=0 or
    (kind<>'gate_opening' and state<>'draft' and submitted_at is not null
      and num_nonnulls(processing_rule_version_id,processing_due_at)=2
      and processing_due_at>submitted_at)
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
        or ((kind in ('permanent_vehicle','parking_access','cleaning')
          or (kind='entrance_pass' and processing_rule_version_id is not null))
          and num_nonnulls(rule_version_id,reaction_start_at,reaction_due_at)=0)
        or (kind<>'gate_opening' and reserve_escalation
          and num_nonnulls(reserve_person_id,reaction_start_at,reaction_due_at)=3
          and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at
          and (reserved_at is null or reserved_at >= reaction_due_at))
      ))
  );

-- Тот же порядок блокировок, что при публикации версии из кабинета.
select pg_advisory_xact_lock(814733,5);

insert into public.time_rule(key)
values ('permanent_vehicle_processing'), ('parking_access_processing'),
       ('entrance_pass_issue'), ('cleaning_processing')
on conflict (key) do nothing;

with initial(key, hours) as (
  values ('permanent_vehicle_processing',24), ('parking_access_processing',24),
         ('entrance_pass_issue',24), ('cleaning_processing',8)
)
insert into public.time_rule_version(rule_id,version,params,reason)
select r.id,coalesce(v.version,0)+1,jsonb_build_object('hours',i.hours,'clock','calendar'),
       'Срок обработки заявки'
from initial i join public.time_rule r on r.key=i.key
left join lateral (
  select version,params from public.time_rule_version
  where rule_id=r.id order by version desc limit 1
) v on true
where v.version is null or (
  i.key='entrance_pass_issue' and (
    (v.params->'hours') is distinct from to_jsonb(i.hours)
    or (v.params->>'clock') is distinct from 'calendar'
  )
)
on conflict (rule_id,version) do nothing;
