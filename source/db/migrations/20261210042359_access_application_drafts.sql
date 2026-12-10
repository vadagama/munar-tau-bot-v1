-- ADR-024, ZAY-01/02/05: серверное хранение черновиков заявок.
create table public.access_barrier (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  location text not null check (length(trim(location)) > 0),
  active boolean not null default false
);

create table public.access_application (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind = 'gate_opening'),
  state text not null default 'draft' check (state = 'draft'),
  author_person_id uuid not null references public.person(id),
  premises_id uuid references public.premises(id) on delete set null,
  barrier_id uuid not null references public.access_barrier(id),
  is_test boolean not null,
  plate_number text not null check (length(trim(plate_number)) between 1 and 300),
  arrival_mode text not null check (arrival_mode in ('on_arrival', 'scheduled')),
  expected_arrival_at timestamptz,
  track_url text,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  check ((arrival_mode = 'scheduled') = (expected_arrival_at is not null))
);

create index access_application_author_idx on public.access_application(author_person_id, created_at);
create index access_application_premises_idx on public.access_application(premises_id);
create index access_application_barrier_idx on public.access_application(barrier_id);

alter table public.access_barrier enable row level security;
alter table public.access_application enable row level security;
revoke all on public.access_barrier, public.access_application from public, anon, authenticated;
