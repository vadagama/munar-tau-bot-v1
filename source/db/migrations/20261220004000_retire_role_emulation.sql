-- Старый кабинет с открытой тестовой персоной должен заново пройти вход.
with closed as (
  update emulation_session
     set state = 'ended', ended_at = now()
   where state = 'active'
   returning tech_admin_profile_id
)
update access_session
   set revoked_at = now(), revoked_reason = 'Завершение пилота эмуляции ролей'
 where revoked_at is null and profile_id in (select tech_admin_profile_id from closed);

alter table emulation_session drop constraint if exists emulation_session_retired;
alter table emulation_session add constraint emulation_session_retired check (state <> 'active');
