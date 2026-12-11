-- ZAY-03. Старые записи могут не иметь привязки. Новые проверяются при создании.
alter table public.access_barrier
  add column building_id uuid references public.building(id) on delete set null,
  add constraint access_barrier_building_kind_check
    check (building_id is null or kind in ('parking_gate', 'entrance_door'));

create index access_barrier_building_idx on public.access_barrier(building_id)
  where building_id is not null;
