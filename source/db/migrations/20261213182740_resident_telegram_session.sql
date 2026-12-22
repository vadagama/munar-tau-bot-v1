-- ADR-026: отдельный сеанс жителя. Источник идентичности — проверенный Telegram ID.
create table public.resident_telegram_session (
  id uuid primary key default gen_random_uuid(),
  launch_hash text not null unique check (launch_hash ~ '^[a-f0-9]{64}$'),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  telegram_user_id bigint not null check (telegram_user_id > 0),
  profile_id uuid references public.profile(id) on delete set null,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index resident_telegram_session_profile_idx on public.resident_telegram_session(profile_id);
alter table public.resident_telegram_session enable row level security;
revoke all on table public.resident_telegram_session from public, anon, authenticated, service_role;
