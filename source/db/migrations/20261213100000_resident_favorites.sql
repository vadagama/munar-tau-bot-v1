create table public.resident_favorite (
  profile_id uuid not null references public.profile(id) on delete cascade,
  is_test boolean not null,
  source_type text not null check (source_type in ('application', 'request')),
  source_id uuid not null,
  created_at timestamptz not null default now(),
  snapshot_version smallint not null default 1,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  primary key (profile_id, is_test, source_type, source_id)
);

create index resident_favorite_list_idx
  on public.resident_favorite (profile_id, is_test, source_type, created_at desc, source_id desc);

alter table public.resident_favorite enable row level security;
revoke all on public.resident_favorite from anon, authenticated;
