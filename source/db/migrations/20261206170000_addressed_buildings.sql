-- REG-11. Корпус карты может иметь только строительный код (2K, 18A1).
-- После внесения адреса корпус автоматически доступен в рабочих сценариях.
create view public.building_with_address with (security_invoker = true) as
select id, code, name, construction_phase
from public.building
where btrim(code) !~* '^[0-9]+[a-z]+[0-9]*$'
   or lower(regexp_replace(coalesce(nullif(btrim(name), ''), btrim(code)),
        '^(дом[[:space:]]+|үй[[:space:]]+)?(корпус[[:space:]]+)?', '', 'i')) <> lower(btrim(code));

revoke all on public.building_with_address from public, anon, authenticated;
