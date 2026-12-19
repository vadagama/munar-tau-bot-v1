-- AUD-02. До появления auth.login начало сеанса сохранялось только в access_session.
-- Без исторического снимка области домов не приписываем событию текущую область.
insert into audit_log (at, actor_person_id, actor_profile_id, action, entity_type, entity_id, meta)
select s.started_at, p.person_id, p.id, 'auth.login', 'access_session', s.id,
       '{"staff_at_event":true,"source":"access_session"}'::jsonb
from access_session s
join profile p on p.id = s.profile_id
join person n on n.id = p.person_id
where not p.is_test and not n.is_test
  and exists (
    select 1 from staff_assignment sa
    where sa.person_id = n.id and sa.status = 'active'
      and sa.created_at <= s.started_at
      and (sa.valid_from is null or sa.valid_from <= s.started_at)
      and (sa.valid_until is null or s.started_at < sa.valid_until)
  )
  and not exists (
    select 1 from audit_log a
    where a.entity_type = 'access_session' and a.entity_id = s.id and a.action = 'auth.login'
  );
