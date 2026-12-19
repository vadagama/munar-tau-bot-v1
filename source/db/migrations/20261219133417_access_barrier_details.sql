-- ZAY-03. Координаты и описание доступны для каждого типа ограждения.
alter table public.access_barrier
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists description text,
  drop constraint if exists access_barrier_coordinates_check,
  add constraint access_barrier_coordinate_pair_check
    check (
      (latitude is null and longitude is null)
      or (
        latitude is not null and longitude is not null
        and latitude between -90 and 90 and longitude between -180 and 180
      )
    ),
  add constraint access_barrier_description_length_check
    check (char_length(description) <= 1000);
