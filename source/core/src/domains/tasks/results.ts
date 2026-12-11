import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor } from "../../pdp/types.ts";
import { invalid, type Row } from "../registry/validation.ts";
import { isManager, type RequestRow } from "../requests/access.ts";
import { documentObligationSnapshot } from "../documents/snapshot.ts";

/** Вызов выполняется под блокировкой обращения при передаче результата. */
export async function selectResultReport(
  exec: DbExecutor,
  actor: Actor,
  request: RequestRow,
  reportId: unknown,
): Promise<string | undefined> {
  if (reportId === undefined) return undefined;
  const unavailable = "Выберите действующий принятый отчёт по этому обращению";
  if (typeof reportId !== "string" || !reportId.trim() || reportId.length > 36) invalid(unavailable);
  const [report] = await exec.query<{ id: string; is_test: boolean }>(
    `select r.id,t.is_test from task t
     join lateral (select id from task_report where task_id=t.id order by version desc limit 1) r on true
     where t.request_id=$1 and t.state='accepted_admin' and r.id::text=$2
     for update of t`,
    [request.id, reportId],
  );
  if (!report || report.is_test !== actor.person.isTest) invalid(unavailable);
  const allowed = request.building_id === null
    ? await isManager(exec, actor, request)
    : can(actor, "task.manage", {
      taskAccess: { buildingIds: [request.building_id], assigneeId: null, isTest: report.is_test },
    }).allow;
  if (!allowed) invalid(unavailable);
  return report.id;
}

/** Документы обязательны и у вопросов/жалоб, для которых задания не нужны. */
export async function requestResultSnapshot(exec: DbExecutor, id: string, needsWork: boolean, allowCanceledLocal = false) {
  return needsWork ? taskResultSnapshot(exec, id, allowCanceledLocal) : {
    task_report_ids: [] as string[], task_results: [] as Row[],
    document_versions: await documentObligationSnapshot(exec, id, [], []),
  };
}
/** Общая работа блокируется раньше обращения, как в сервисе заданий. */
export async function lockRequestWorks(exec: DbExecutor, id: string) {
  await exec.query(
    "select w.id from common_work w join common_work_request l on l.common_work_id=w.id where l.request_id=$1 order by w.id for update of w",
    [id],
  );
}
/** Состав комплекта выводится из БД, клиент не может подставить чужой отчёт. */
export async function taskResultSnapshot(
  exec: DbExecutor,
  id: string,
  allowCanceledLocal = false,
): Promise<{ task_report_ids: string[]; task_results: Row[]; document_versions: { requirement_id: string; document_id: string; document_version_id: string }[] }> {
  const works = await exec.query<{ id: string; state: string }>(
    "select w.id,w.state from common_work w join common_work_request l on l.common_work_id=w.id where l.request_id=$1",
    [id],
  );
  if (works.some((w) => w.state !== "completed")) {
    invalid("Связанные общие работы ещё не завершены");
  }
  const linked = await exec.query<Row>(
    `select t.id,t.number,t.request_id,t.common_work_id,t.state,t.is_required,t.document_required,r.id as report_id,r.version as report_version,r.performed_work,r.performed_at,r.result,r.limitations
 from task t left join lateral (select * from task_report where task_id=t.id order by version desc limit 1) r on true
 where (t.request_id=$1 and (t.is_required or $3::boolean)) or (t.is_required and t.common_work_id=any($2::uuid[]))
 order by t.id for update of t`,
    [id, works.map((w) => w.id), allowCanceledLocal],
  );
  const canceledLocal = (task: Row) => allowCanceledLocal && task.request_id === id && task.state === "canceled";
  const tasks = linked.filter(task => task.is_required && !canceledLocal(task));
  if (
    (!tasks.length && !linked.some(canceledLocal)) ||
    tasks.some((t) => t.state !== "accepted_admin" || !t.report_id)
  ) invalid("Не все необходимые задания приняты с отчётом");
  if (works.some((w) => !tasks.some((t) => t.common_work_id === w.id))) {
    invalid("У общей работы нет принятого обязательного объёма");
  }
  const documents = await documentObligationSnapshot(exec, id, tasks.map(t => String(t.id)), tasks.filter(t => t.document_required).map(t => String(t.id)));
  return {
    document_versions: documents,
    task_report_ids: tasks.map((t) => String(t.report_id)),
    task_results: tasks.map((t) => ({
      task_number: t.number,
      report_id: t.report_id,
      report_version: t.report_version,
      performed_work: t.performed_work,
      performed_at: t.performed_at,
      result: t.result,
      limitations: t.limitations,
    })),
  };
}
