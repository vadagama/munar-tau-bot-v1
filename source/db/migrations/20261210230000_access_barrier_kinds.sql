-- ZAY-03: расширение справочника ограждений без изменения существующих идентификаторов.
alter table public.access_barrier
  add column kind text not null default 'barrier'
    check (kind in ('barrier', 'wicket', 'parking_gate', 'entrance_door')),
  drop constraint access_barrier_location_check,
  alter column location set default '';
