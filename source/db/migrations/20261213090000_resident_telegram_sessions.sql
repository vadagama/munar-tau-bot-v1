create table public.resident_telegram_session (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null,
  launch_hash text not null unique,
  token_hash text not null unique,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table public.resident_telegram_session enable row level security;
revoke all on public.resident_telegram_session from anon, authenticated;
