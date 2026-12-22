import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { canHandleGateApplication, canManageGate } from "../access-applications/gate-access.ts";
import {
  applicationBuilding,
  staffApplicationParams,
  staffManagedApplicationScope,
  staffOwnApplicationScope,
} from "../access-applications/gate-queries.ts";
import type { Row } from "../registry/validation.ts";
import type { ReportScope } from "./queries.ts";

export function applicationReportAccess(actor: Actor, row: Row) {
  const buildingId = row.building_id as string | null;
  const commonGate = row.kind === "gate_opening";
  return actor.person.status === "active" && row.is_test === actor.person.isTest && row.state !== "draft" && (
    canManageGate(actor, buildingId, commonGate) || (row.assigned_person_id === actor.person.id &&
      canHandleGateApplication(actor, buildingId, actor.person.isTest, commonGate))
  );
}

export async function queryApplicationReport(
  exec: DbExecutor, actor: Actor, scope: ReportScope,
  period: { from: string; to: string }, asOf: string, state: string | null,
) {
  return exec.query<Row>(`/* report.applications */
    select a.id, a.number, a.kind, coalesce(a.variant_name,a.kind_name) as variant_name,
      observed.state, assignee.full_name as assignee_name,
      a.submitted_at::text, a.reaction_due_at::text
    from access_application a
    left join lateral (
      select
        (array_agg(entry.changes->>'state' order by entry.at desc, entry.id desc)
          filter (where entry.at < $9::timestamptz and entry.changes ? 'state'))[1] as state,
        (array_agg(entry.changes->>'assigned_person_id' order by entry.at desc, entry.id desc)
          filter (where entry.at < $9::timestamptz and entry.changes ? 'assigned_person_id'))[1] as assignee_id,
        bool_or(entry.at >= $9::timestamptz and entry.changes ? 'state') as state_changed,
        bool_or(entry.at >= $9::timestamptz and entry.changes ? 'assigned_person_id') as assignee_changed
      from (
        select l.id, l.at, case when jsonb_typeof(l.after)='string'
          then (l.after #>> '{}')::jsonb else l.after end as changes
        from audit_log l where l.entity_type='access_application' and l.entity_id=a.id
      ) entry
    ) history on true
    cross join lateral (
      select coalesce(history.state, case when history.state_changed is not true then a.state end) as state,
        coalesce(history.assignee_id::uuid, case when history.assignee_changed is not true then a.assigned_person_id end) as assignee_id
    ) observed
    left join person assignee on assignee.id=observed.assignee_id and assignee.is_test=a.is_test
    where a.is_test=$1 and a.state<>'draft'
      and (${staffManagedApplicationScope} or (${staffOwnApplicationScope} and observed.assignee_id=$4))
      and ($7::uuid[] is null or ${applicationBuilding}=any($7::uuid[]))
      and ($8::uuid is null or observed.assignee_id=$8)
      and a.submitted_at >= $10::timestamptz and a.submitted_at < least($11::timestamptz,$9::timestamptz)
      and ($12::text is null or observed.state=$12)
    order by a.submitted_at desc, a.id limit 10001`,
  [...staffApplicationParams(actor), scope.selected_building_ids,
    scope.assignee_id, asOf, period.from, period.to, state]);
}
