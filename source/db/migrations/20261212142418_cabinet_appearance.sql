-- UI-01. Единое оформление рабочего кабинета ОСИ.
create table public.cabinet_appearance (
  singleton boolean primary key default true check (singleton),
  theme text not null default 'green' check (theme in ('green', 'neutral')),
  artwork text not null default 'evening' check (artwork in ('evening', 'winter', 'none')),
  version integer not null default 1 check (version > 0)
);

alter table public.cabinet_appearance enable row level security;
revoke all on table public.cabinet_appearance from public, anon, authenticated;
insert into public.cabinet_appearance default values;
