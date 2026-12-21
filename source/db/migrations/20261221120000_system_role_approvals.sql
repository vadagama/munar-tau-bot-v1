create table system_role_approval (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references person(id),
  owner_person_id uuid not null references person(id),
  operator_person_id uuid not null references person(id),
  operation text not null check (operation in (
    'correct_demo_chairman', 'grant_root', 'revoke_root', 'correct_demo_and_grant_root'
  )),
  expected_version text not null,
  reason text not null,
  approved_at timestamptz not null default now(),
  applied_at timestamptz,
  check (operator_person_id <> owner_person_id and operator_person_id <> person_id)
);

alter table system_role_approval enable row level security;
revoke all on system_role_approval from public, anon, authenticated;
