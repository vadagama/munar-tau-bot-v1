import { templateNotice } from "../../templates/notice.ts";
import { syncTaskTimers } from "./timing.ts";
import { TASK_STATE_TEXT } from "../../locales/tasks.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { notifyPerson } from "../registrations/notifications.ts";
import type { TaskRow } from "./access.ts";

export async function taskLog(
  deps: RegistryDeps,
  exec: DbExecutor,
  actor: Actor,
  row: TaskRow,
  action: string,
  from: string | null,
  reason: string | null = null,
  meta: Row = {},
) {
  await syncTaskTimers(exec,row,from);
  await exec.query(
    `insert into task_log(task_id,from_state,to_state,actor_person_id,reason,meta)
    values ($1,$2,$3,$4,$5,($6::text::jsonb)||jsonb_build_object('report',
      (select jsonb_build_object('assignee_person_id',t.assignee_person_id,'due_at',t.due_at,'acceptance_due_at',t.acceptance_due_at,'rework_due_at',t.rework_due_at) from task t where t.id=$1)))`,
    [
      row.id,
      from,
      row.state,
      actor.person.id,
      reason,
      JSON.stringify({
        action,
        version: row.version,
        ...meta,
        real_person_id: actor.emulation?.realPersonId ?? actor.person.id,
        emulation_session_id: actor.emulation?.sessionId ?? null,
      }),
    ],
  );
  await recordAudit(
    deps,
    exec,
    actor,
    `task.${action}`,
    "task",
    row.id,
    row.building_ids,
    from ? { state: from } : null,
    { state: row.state, version: row.version },
  );
  await exec.query(
    "insert into outbox(event_type,payload,processed_at) values ($1,$2::text::jsonb,now())",
    [
      `task.${action}`,
      JSON.stringify({
        task_id: row.id,
        version: row.version,
        is_test: row.is_test,
      }),
    ],
  );
  for (
    const personId of new Set([
      row.created_by,
      row.assignee_person_id,
      typeof meta.previous_assignee_id === "string"
        ? meta.previous_assignee_id
        : null,
    ])
  ) {
    if (personId && personId !== actor.person.id) {
      // Личный факт снятия назначения доступен прежнему исполнителю после отзыва task.read.
      // Никаких текущих сведений или ссылки на закрытую карточку в этом сообщении нет.
      if (personId === meta.previous_assignee_id && personId !== row.assignee_person_id) {
        await notifyPerson(exec, personId, templateNotice("notices.tasks_service_task_log_1", {row_number: row.number}),
          `task:${row.id}:${row.version}:unassigned:${personId}`,
          { audience: "personal", isTest: row.is_test, bot: "worker" });
        continue;
      }
      await notifyPerson(
        exec,
        personId,
        templateNotice(action === "request_pause" ? "notices.tasks_service_task_log_2_pause" : action === "found_problem" ? "notices.tasks_service_task_log_2_problem" : "notices.tasks_service_task_log_2", {row_number:row.number,state_ru:TASK_STATE_TEXT[row.state]?.ru,state_kk:TASK_STATE_TEXT[row.state]?.kk,reason}),
        `task:${row.id}:${row.version}:${action}:${personId}`,
        {taskId:row.id,buildingIds:row.building_ids,isTest:row.is_test,audience:personId===row.assignee_person_id ? "personal" : "staff",type:row.state==="awaiting_acceptance" ? "task.assignment" : "personal",important:row.state==="awaiting_acceptance",bot:"worker"},
      );
    }
  }
}
