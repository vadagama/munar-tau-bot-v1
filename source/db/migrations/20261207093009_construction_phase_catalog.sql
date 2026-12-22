-- REG-11: keep existing building assignments when introducing editable names.
create table public.construction_phase (
  id smallint primary key check (id between 1 and 5),
  name text not null check (char_length(btrim(name)) between 1 and 120)
);

alter table public.construction_phase enable row level security;
revoke all on public.construction_phase from public, anon, authenticated;

create unique index construction_phase_name_idx
  on public.construction_phase (lower(name));

insert into public.construction_phase (id, name)
select id, id || '-я очередь' from generate_series(1, 5) as phases(id);

alter table public.building
  drop constraint building_construction_phase_check,
  add constraint building_construction_phase_fk
    foreign key (construction_phase) references public.construction_phase (id) on delete set null;

create index building_construction_phase_idx on public.building (construction_phase);
