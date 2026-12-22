import type { DbExecutor } from "../../db/client.ts";
import type { Actor, ResourceRef } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import type { Row } from "../registry/validation.ts";
import { taskInstruction } from "./instruction.ts";
import type { TaskState } from "./fsm.ts";
import { isManager, type RequestRow } from "../requests/access.ts";
import { canAskRequestClarification } from "../requests/fsm.ts";
export interface TaskRow extends Row {
  id: string; request_id: string | null; common_work_id: string | null;
  building_ids: string[]; assignee_person_id: string | null;
  territory_request?: ResourceRef["requestAccess"] | null;
  assignee_name?: string | null;
  linked_request?: { id: string; number: string } | null;
  state: TaskState; prev_state: TaskState | null; is_test: boolean; version: number;
  created_by: string; number: string; started_at: string | null;
  depends_on_task_id: string | null; access_required: boolean; is_required: boolean;
}
export function taskResource(row: TaskRow): ResourceRef {
  return { taskAccess: { buildingIds: row.building_ids, assigneeId: row.assignee_person_id, isTest: row.is_test },
    requestAccess: row.territory_request ?? undefined };
}
export function publicTask({ territory_request: _territoryRequest, ...row }: TaskRow): TaskRow {
  if (typeof row.instruction === "string" && typeof row.title === "string") {
    const { object, description } = taskInstruction({
      instruction: row.instruction, title: row.title, request_id: row.request_id, template_id: row.template_id,
    });
    if (object) return { ...row, instruction: object + "\n\n" + description };
  }
  return row;
}

export const TASK_SELECT = `select t.*,a.full_name as assignee_name,case when t.request_id is not null then
 array_remove(array[r.building_id],null) else w.building_ids end as building_ids,
 case when r.id is not null and r.building_id is null then jsonb_build_object(
   'chairmanOnly', r.complaint_route='chairman', 'authorId', r.author_person_id, 'buildingId', null::uuid,
   'state', r.state, 'isTest', r.is_test, 'participant', false, 'activeAuthor', false,
   'complaintSubjectId', r.complaint_subject_person_id
 ) end as territory_request
 from task t left join person a on a.id=t.assignee_person_id left join request r on r.id=t.request_id left join common_work w on w.id=t.common_work_id`;
export async function requireTask(exec: DbExecutor, actor: Actor, id: string,
  action: "task.read" | "task.manage" | "task.execute" = "task.read", lock = false): Promise<TaskRow> {
  const [row] = await exec.query<TaskRow>(`${TASK_SELECT} where t.id=$1${lock ? " for update of t" : ""}`, [id]);
  if (!row || !can(actor, action, taskResource(row)).allow) throw new ApiError(action === "task.read" ? "NOT_FOUND" : "FORBIDDEN");
  return row;
}

export async function canAskTaskClarification(exec: DbExecutor, actor: Actor, task: TaskRow, request: RequestRow) {
  return task.request_id === request.id &&
    task.is_test === request.is_test &&
    (["awaiting_acceptance", "accepted", "in_progress", "rework", "suspended"] as TaskState[]).includes(task.state) &&
    can(actor, "task.execute", taskResource(task)).allow &&
    canAskRequestClarification(request.state) &&
    (request.kind !== "complaint" || await isManager(exec, actor, request));
}

/** ROL-02d: принять собственный отчёт по заданию может председатель. */
export function canAcceptTaskReport(actor: Actor, row: TaskRow, reportAuthorId: unknown): boolean {
  if (row.state !== "on_review" || typeof reportAuthorId !== "string" ||
    !can(actor, "task.manage", taskResource(row)).allow) return false;
  return actor.assignments.some(assignment => assignment.role === "chairman") ||
    (reportAuthorId !== actor.person.id && row.assignee_person_id !== actor.person.id);
}
