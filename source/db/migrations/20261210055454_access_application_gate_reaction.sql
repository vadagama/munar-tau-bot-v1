-- ZAY-04: принятие и передача резервному.
alter table public.access_application
  add column reserved_at timestamptz,
  add column accepted_at timestamptz,
  drop constraint access_application_state_check,
  add constraint access_application_state_check check (state in ('draft','new','in_work')),
  drop constraint access_application_registration_check,
  add constraint access_application_registration_check check (
    (state = 'draft'
      and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,rule_version_id,
        submitted_at,reaction_start_at,reaction_due_at,reserved_at,accepted_at) = 0)
    or
    (state in ('new','in_work')
      and num_nonnulls(number,barrier_name,shift_id,assigned_person_id,reserve_person_id,rule_version_id,
        submitted_at,reaction_start_at,reaction_due_at) = 9
      and reaction_due_at > reaction_start_at and reaction_start_at >= submitted_at
      and (state = 'in_work') = (accepted_at is not null)
      and (reserved_at is null or reserved_at >= reaction_due_at))
  );
drop index public.access_application_reaction_due_idx;
create index access_application_reaction_due_idx on public.access_application(reaction_due_at)
  where state='new' and reserved_at is null;

-- Дополнительное условие быстрого тика в средах с pg_cron.
create function public.gate_attention_pending() returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1 from public.access_application
      where state='new' and reserved_at is null and reaction_due_at <= now()
  )
$$;
revoke all on function public.gate_attention_pending() from public, anon, authenticated;
