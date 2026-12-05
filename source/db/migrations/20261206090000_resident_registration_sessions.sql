-- This migration installs a trigger on registration. Follow the ADR-019 lock order.
select public.audience_clock();

create table public.resident_registration_session (
  id uuid primary key references auth.sessions(id) on delete cascade,
  telegram_user_id bigint not null,
  started_at timestamptz not null,
  last_activity_at timestamptz not null,
  revoked_at timestamptz
);
create index resident_registration_session_telegram_idx
  on public.resident_registration_session (telegram_user_id) where revoked_at is null;

create table public.resident_registration_limit (
  telegram_user_id bigint primary key,
  window_at timestamptz not null default now(),
  count integer not null default 0,
  revoked_before timestamptz
);

alter table public.resident_registration_session enable row level security;
alter table public.resident_registration_limit enable row level security;
revoke all on public.resident_registration_session, public.resident_registration_limit
  from public, anon, authenticated;

-- Preserve the onboarding clock on first access after registration is approved.
create function public.inherit_resident_registration_session() returns trigger
language plpgsql set search_path = '' as $$
declare
  previous public.resident_registration_session%rowtype;
begin
  select * into previous from public.resident_registration_session where id = new.id;
  if found then
    new.started_at := previous.started_at;
    new.last_activity_at := previous.last_activity_at;
    new.revoked_at := previous.revoked_at;
  end if;
  return new;
end
$$;
revoke all on function public.inherit_resident_registration_session() from public, anon, authenticated;
create trigger inherit_resident_registration_session before insert on public.access_session
  for each row execute function public.inherit_resident_registration_session();

-- Both Telegram and APK (and staff management) use the same withdrawal transition.
create function public.revoke_resident_registration_sessions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.telegram_user_id is not null and new.premises_id is null and new.superseded_by is null
    and new.state = 'withdrawn' and old.state is distinct from new.state then
    insert into public.resident_registration_limit (telegram_user_id, revoked_before)
    values (new.telegram_user_id, clock_timestamp())
    on conflict (telegram_user_id) do update set revoked_before = excluded.revoked_before;
    update public.resident_registration_session set revoked_at = clock_timestamp()
    where telegram_user_id = new.telegram_user_id and revoked_at is null;
  end if;
  return new;
end
$$;
revoke all on function public.revoke_resident_registration_sessions() from public, anon, authenticated;
create trigger revoke_resident_registration_sessions after update of state on public.registration
  for each row execute function public.revoke_resident_registration_sessions();
