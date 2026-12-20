-- ADR-026: идентификатор профиля необязателен для сеанса регистрации.
-- Таблица уже создана миграцией 20261213090000.
alter table public.resident_telegram_session
  add column if not exists profile_id uuid references public.profile(id) on delete set null;

create index if not exists resident_telegram_session_profile_idx on public.resident_telegram_session(profile_id);
alter table public.resident_telegram_session enable row level security;
revoke all on table public.resident_telegram_session from public, anon, authenticated, service_role;
