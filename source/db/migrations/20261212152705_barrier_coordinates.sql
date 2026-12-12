-- ZAY-03. Координаты остаются необязательными для старых и новых ограждений.
alter table public.access_barrier
  add column latitude double precision,
  add column longitude double precision,
  add constraint access_barrier_coordinates_check check (
    (latitude is null and longitude is null)
    or (
      kind in ('barrier', 'wicket')
      and latitude is not null and longitude is not null
      and latitude between -90 and 90 and longitude between -180 and 180
    )
  );
