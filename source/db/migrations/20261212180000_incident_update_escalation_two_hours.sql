-- EMG-05/TIM-04: уведомление председателя через два часа после пропущенного обновления.
select pg_advisory_xact_lock(814733,5);

insert into public.time_rule_version(rule_id,version,params,reason)
select r.id,coalesce(v.version,0)+1,'{"hours":2,"clock":"calendar"}'::jsonb,
       'Уведомление председателя через 2 календарных часа после пропущенного обновления по аварии'
from public.time_rule r
left join lateral (
  select version,params from public.time_rule_version
  where rule_id=r.id order by version desc limit 1
) v on true
where r.key='incident_update_escalation'
  and (v.params->'hours' is distinct from '2'::jsonb or v.params->>'clock' is distinct from 'calendar')
on conflict (rule_id,version) do nothing;
