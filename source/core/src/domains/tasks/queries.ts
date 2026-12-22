import { readTaskActivity } from "./activity.ts";
import { listTaskAssignees } from "./assignees.ts";
import { formatPremisesAddress } from "../../locales/registry.ts";
import type { Actor } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import type { RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { isManager, requireRequest, type RequestRow } from "../requests/access.ts";
import {
  requireTask,
  canAcceptTaskReport,
  canAskTaskClarification,
  TASK_SELECT,
  publicTask,
  taskResource,
  type TaskRow,
} from "./access.ts";

export async function getTask(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    const row = await requireTask(exec, actor, id);
    const request = row.request_id
      ? (await exec.query<RequestRow>("select * from request where id=$1", [row.request_id]))[0]
      : undefined;
    const linkedRequest = request && await isManager(exec, actor, request)
      ? { id: request.id, number: request.number }
      : null;
    const canManage = can(actor, "task.manage", taskResource(row)).allow;
    const { log, reports } = await readTaskActivity(exec, [id], canManage ? undefined : actor.person.id);
    return {
      ...publicTask(row),
      linked_request: linkedRequest,
      can_ask_clarification: !!request && await canAskTaskClarification(exec, actor, row, request),
      methodology: row.template_id
        ? (await exec.query(
          "select v.version,v.created_at,p.full_name as author_name from job_template_version v join person p on p.id=v.created_by where v.template_id=$1 and v.version=$2",
          [row.template_id, row.template_version],
        ))[0]
        : null,
      ...(can(actor, "task.manage", taskResource(row)).allow ? { delivery_failures: await exec.query(
        "select n.id,n.last_error,f.state as followup_state from notification n left join notification_followup f on f.notification_id=n.id where n.task_id=$1 and n.state='failed' and n.is_test=$2 order by n.created_at desc limit 50", [id,actor.person.isTest],
      ) } : {}),
      can_manage: can(actor, "task.manage", taskResource(row)).allow,
      can_execute: can(actor, "task.execute", taskResource(row)).allow,
      log,
      reports,
      can_approve: canAcceptTaskReport(actor,row,reports.at(-1)?.created_by),
      pending_files: await exec.query(
        `select a.id,a.filename,a.size_bytes,a.status,a.mime from attachment a
         where a.task_id=$1 and a.uploaded_by=$2 and a.task_report_id is null and a.discarded_at is null
         and not exists (select 1 from task_log l where l.task_id=$1
           and l.meta->>'action'='found_problem' and (l.meta->'attachment_ids') ? a.id::text)
         order by a.created_at,a.id`,
        [id, actor.person.id],
      ),
      visits: await exec.query(
        "select * from visit where task_id=$1 order by created_at",
        [id],
      ),
    };
  });
}
export async function listTasks(
  deps: RegistryDeps,
  actor: Actor,
  input: Row = {},
  limit: number | null = 100,
): Promise<TaskRow[]> {
  // SQL-область до LIMIT, PDP повторно проверяет каждую возвращённую строку.
  const scope = [
    ...new Set(
      actor.assignments.filter((a) =>
        ["administrator", "deputy"].includes(a.role)
      ).flatMap((a) => a.scopeBuildingIds ?? []),
    ),
  ];
  const staff = actor.assignments.length > 0;
  const chairman = actor.assignments.some((a) => a.role === "chairman");
  const managesTerritory = actor.assignments.some(a => a.role === "administrator" || a.role === "deputy");
  const rows = await deps.db.query<TaskRow>(
    `${TASK_SELECT} where t.is_test=$1 and ($2::uuid is null or t.request_id=$2)
    and (not $7::boolean or t.assignee_person_id=$5)
    and ($3::boolean or r.building_id=any($4::uuid[]) or (cardinality(w.building_ids)>0 and w.building_ids <@ $4::uuid[])
      or ($8::boolean and r.id is not null and r.building_id is null and r.state <> 'draft'
        and r.complaint_route is distinct from 'chairman' and r.complaint_subject_person_id is distinct from $5)
      or (t.assignee_person_id=$5 and $6::boolean))
    order by t.created_at desc,t.id limit $9`,
    [
      actor.person.isTest,
      input.request_id ?? null,
      chairman,
      scope,
      actor.person.id,
      staff,
      input.mine === "1",
      managesTerritory,
      limit,
    ],
  );
  const visible = rows.filter((row) => can(actor, "task.read", taskResource(row)).allow);
  const requestIds = [...new Set(visible.flatMap(row => row.request_id ? [row.request_id] : []))];
  const references = new Map<string, { id: string; number: string }>();
  if (requestIds.length) {
    const requests = await deps.db.query<RequestRow>(
      "select * from request where id=any($1::uuid[])", [requestIds],
    );
    for (const request of requests) {
      // Та же политика, что у linked_request в getTask: назначение само по себе
      // не открывает исходное обращение, жалобы и черновики проверяются отдельно.
      if (await isManager(deps.db, actor, request)) {
        references.set(request.id, { id: request.id, number: String(request.number) });
      }
    }
  }
  return visible.map(row => ({ ...publicTask(row), linked_request: references.get(row.request_id ?? "") ?? null }));
}

/** Мобильный список использует ту же PDP-область, что и «Мои задания». */
export async function listWorkerTasks(deps: RegistryDeps, actor: Actor) {
  const tasks = await listTasks(deps, actor, { mine: "1" }, null);
  const ids = tasks.map(task => task.id);
  if (!ids.length) return [];
  const { log, reports } = await readTaskActivity(deps.db, ids, actor.person.id);
  const places = await deps.db.query<{
    id: string; building: string | null; kind: string | null; room: string | null; urgent: boolean;
  }>(
    `select t.id,coalesce(nullif(b.name,''),b.code) as building,p.kind,p.number as room,
       coalesce(r.urgency in ('high','critical'), false) or t.overdue_at is not null as urgent
     from task t left join request r on r.id=t.request_id
     left join building_with_address b on b.id=r.building_id
     left join premises p on p.id=r.premises_id and t.access_required
     where t.id=any($1::uuid[]) and t.assignee_person_id=$2 and t.is_test=$3`,
    [ids, actor.person.id, actor.person.isTest],
  );
  const placesByTask = new Map(places.map(place => [place.id, place]));
  return tasks.flatMap(task => {
    const place = placesByTask.get(task.id);
    if (!place) return [];
    return [{
      ...task,
      work_place: formatPremisesAddress(place.building, place.kind, place.room, actor.profile.language),
      urgent: place.urgent,
      log: log.filter(item => item.task_id === task.id),
      reports: reports.filter(item => item.task_id === task.id).map(({ version, performed_at, created_at }) =>
        ({ version, performed_at, created_at })),
    }];
  });
}

export async function taskAssignees(
  deps: RegistryDeps,
  actor: Actor,
  requestId: string,
) {
  const row = await requireRequest(deps.db, actor, requestId, "request.manage");
  return listTaskAssignees(deps.db, row.is_test, row.building_id ? [row.building_id] : []);
}
