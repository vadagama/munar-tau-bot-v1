import { lockCommonParents, managesArea, syncCommonWork } from "./common.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { invalid, jsonValue, type Row } from "../registry/validation.ts";
import { content, dateInput } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { checkVersion, CLOSED_STATES } from "../requests/fsm.ts";
import { requireTask, canAcceptTaskReport, TASK_SELECT, publicTask, type TaskRow } from "./access.ts";
import { nextTaskState } from "./fsm.ts";
import { validateEvidenceAcceptance } from "./report.ts";
import { taskLog } from "./log.ts";
import { evidenceInput, validateAssignee } from "./input.ts";

async function startConditions(exec: DbExecutor, row: TaskRow) {
  if (row.depends_on_task_id) {
    const [dependency] = await exec.query(
      "select state from task where id=$1",
      [row.depends_on_task_id],
    );
    if (dependency?.state !== "accepted_admin") {
      invalid("Предшествующее задание ещё не принято");
    }
  }
  if (
    row.access_required &&
    !(await exec.query(
      "select id from visit where task_id=$1 and status='confirmed' and interval_end>now()",
      [row.id],
    )).length
  ) invalid("Сначала согласуйте визит с автором или участником");
  if (
    row.start_conditions != null &&
    Object.keys(jsonValue<Row>(row.start_conditions)).length
  ) invalid("Условия старта платной услуги ещё не проверены");
}
export async function transitionTask(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  input: Row,
  key: unknown,
): Promise<TaskRow> {
  const action = content(input.action);
  const permission =
    ["accept", "decline", "start", "request_pause"].includes(action)
      ? "task.execute"
      : "task.manage";
  return deps.db.transaction((exec) =>
    idempotent(exec, actor, `tasks:${id}:transition`, key, input, async () => {
      const initial = await requireTask(exec, actor, id, permission);
      // Один порядок блокировок: родитель → задание. Сериализует зависимости.
      const parent = initial.common_work_id
        ? await lockCommonParents(exec, initial.common_work_id)
        : (await exec.query(
          "select state from request where id=$1 for update",
          [initial.request_id],
        ))[0];
      const row = await requireTask(exec, actor, id, permission, true);
      checkVersion(row.version, input.version);
      if (
        action !== "cancel" &&
        (!parent ||
          (initial.request_id
            ? CLOSED_STATES.includes(String(parent.state)) ||
              parent.state === "awaiting_confirmation"
            : parent.state === "canceled" ||
              (parent.state === "completed" && action !== "return")))
      ) {
        invalid(
          "Сначала возобновите обращение или отзовите переданный результат",
        );
      }
      if (action === "request_pause") {
        if (!["accepted", "in_progress"].includes(row.state)) {
          invalid("Остановка запрашивается после принятия задания");
        }
        const reason = content(input.reason, "причину остановки");
        await exec.query(
          "update task set version=version+1,updated_at=now() where id=$1",
          [id],
        );
        const updated = { ...row, version: row.version + 1 };
        await taskLog(deps, exec, actor, updated, action, row.state, reason);
        return publicTask(updated);
      }
      if (row.common_work_id && action === "return") {
        const pending = await exec.query(
          "select r.id from common_work_request l join request r on r.id=l.request_id where l.common_work_id=$1 and r.state='awaiting_confirmation' limit 1",
          [row.common_work_id],
        );
        if (pending.length) {
          invalid("Сначала отзовите переданные результаты связанных обращений");
        }
      }
      if (action === "revise_template" && row.state === "on_review") {
        invalid("Сначала верните отчёт на доработку");
      }
      if (
        action === "replace_canceled" &&
        (row.state !== "canceled" || !row.is_required)
      ) invalid("Заменить можно отменённое обязательное задание");
      const next = action === "replace_canceled" ? row.state : nextTaskState(
        row.state,
        action === "revise_template" ? "reassign" : action,
        row.prev_state,
      );
      if (action === "report") invalid("Отправьте отчёт через /reports");
      let reviewMeta: Row = {};
      if (action === "approve" || action === "return") {
        const [report] = await exec.query(
          "select * from task_report where task_id=$1 order by version desc limit 1",
          [id],
        );
        if (!report) invalid("Отчёт отсутствует");
        checkVersion(Number(report.version), input.report_version);
        if (action === "approve") {
          if (!canAcceptTaskReport(actor, row, report.created_by)) {
            throw new ApiError("FORBIDDEN", "Обратитесь к председателю ОСИ или к уполномоченному сотруднику, который не выполнял задание и не отправлял отчёт");
          }
          if (input.result_checked !== true) {
            invalid("Подтвердите проверку результата и чек-листа");
          }
          const decisions = input.evidence_decisions ?? [];
          if (!Array.isArray(decisions)) {
            invalid("Некорректные решения по доказательствам");
          }
          const normalized = decisions.map((d: unknown) => {
            if (!d || typeof d !== "object") invalid("Некорректное решение");
            return {
              requirementId: content((d as Row).requirement_id),
              reason: content((d as Row).reason),
            };
          });
          validateEvidenceAcceptance(
            jsonValue<string[]>(report.missing_evidence),
            normalized,
          );
          reviewMeta = {
            document_versions: [],
            report_id: report.id,
            report_version: report.version,
            evidence_decisions: normalized,
          };
        } else {
          content(input.expected_result, "ожидаемый результат исправления");
          dateInput(input.rework_due_at);
          if (row.state === "accepted_admin") {
            content(
              input.dependency_review,
              "разбор влияния на зависимые задания",
            );
          }
          reviewMeta = {
            report_id: report.id,
            report_version: report.version,
            expected_result: input.expected_result,
            rework_due_at: input.rework_due_at,
            dependency_review: input.dependency_review ?? null,
          };
        }
      }
      const reason = [
          "decline",
          "suspend",
          "resume",
          "reassign",
          "cancel",
          "replace_canceled",
          "return",
          "revise_template",
        ]
          .includes(action)
        ? content(input.reason, "причину")
        : null;
      let assignee = row.assignee_person_id;
      let nextAction: string | null = null, nextAt: string | null = null;
      if (action === "assign") {
        assignee = content(input.assignee_person_id);
        await validateAssignee(exec, row, assignee);
      }
      if (action === "start" || action === "resume") {
        await startConditions(exec, row);
      }
      if (action === "suspend") {
        nextAction = content(input.next_action, "следующее действие");
        nextAt = dateInput(input.next_action_at);
      }
      if (["decline", "reassign", "revise_template"].includes(action)) {
        assignee = null;
      }
      if (action === "revise_template") {
        const [template] = await exec.query<Row>(
          "select * from job_template where id=$1 for share",
          [content(input.template_id)],
        );
        if (
          !template ||
          !managesArea(
            actor,
            template.buildings as string[],
            Boolean(template.is_test),
          )
        ) throw new ApiError("FORBIDDEN");
        checkVersion(Number(template.version), input.template_version);
        if (
          !template.active ||
          row.building_ids.some((id) =>
            !(template.buildings as string[]).includes(id)
          )
        ) invalid("Шаблон недоступен для объекта задания");
        if (
          row.template_id === template.id &&
          row.template_version === template.version
        ) invalid("Эта версия уже применена");
        const definition = jsonValue<Row>(template.blueprint);
        await exec.query(
          "update task set title=$2,instruction=$3,required_evidence=$4::text::jsonb,template_id=$5,template_version=$6 where id=$1",
          [
            id,
            content(definition.title),
            content(definition.instruction),
            JSON.stringify(evidenceInput(definition.required_evidence)),
            template.id,
            template.version,
          ],
        );
        reviewMeta = {
          previous_template_id: row.template_id ?? null,
          previous_template_version: row.template_version ?? null,
          template_id: template.id,
          template_version: template.version,
          previous_instruction: row.instruction,
          previous_required_evidence: row.required_evidence,
        };
      }
      if (["cancel", "replace_canceled"].includes(action)) {
        if (row.is_required && (input.replacement_task_id != null || action === "replace_canceled")) {
          if (input.stop_checked !== true) {
            invalid("Подтвердите проверку остановки и влияния на зависимые работы");
          }
          const replacement = await requireTask(
            exec,
            actor,
            content(input.replacement_task_id, "заменяющее задание"),
            "task.manage",
            true,
          );
          if (
            replacement.id === id ||
            replacement.request_id !== row.request_id ||
            replacement.common_work_id !== row.common_work_id ||
            !replacement.is_required || replacement.state === "canceled"
          ) invalid("Нужна обязательная замена в том же объёме работ");
          const cycle = await exec.query(
            `with recursive chain as (
            select id,depends_on_task_id from task where id=$1
            union select t.id,t.depends_on_task_id from task t join chain c on t.id=c.depends_on_task_id
          ) select id from chain where id=$2`,
            [replacement.id, id],
          );
          if (cycle.length) {
            invalid("Замена не может зависеть от отменяемого задания");
          }
          const dependents = await exec.query<TaskRow>(
            `${TASK_SELECT} where t.depends_on_task_id=$1`,
            [id],
          );
          if (dependents.some((t) => !!t.started_at)) {
            content(input.dependency_review, "разбор начатых зависимых работ");
          }
          for (
            const dependent of dependents.filter((t) =>
              !t.started_at && t.state !== "canceled"
            )
          ) {
            await exec.query(
              "update task set depends_on_task_id=$2,version=version+1 where id=$1",
              [dependent.id, replacement.id],
            );
            await taskLog(
              deps,
              exec,
              actor,
              { ...dependent, version: dependent.version + 1 },
              "dependency_replaced",
              dependent.state,
              reason,
              {
                previous_dependency_id: id,
                depends_on_task_id: replacement.id,
              },
            );
          }
          reviewMeta = {
            replacement_task_id: replacement.id,
            was_required: true,
            dependency_review: input.dependency_review ?? null,
          };
        } else if (row.is_required) {
          // Отмена не погашает обязательный объём. Зависимости остаются на
          // отменённом задании до явной замены и не разрешают старт работ.
          reviewMeta = { was_required: true, replacement_task_id: null, dependency_review: input.dependency_review ?? null };
        } else if (
          (await exec.query(
            "select id from task where depends_on_task_id=$1 and state not in ('canceled','accepted_admin')",
            [id],
          )).length
        ) invalid("Сначала разберите зависимые задания");
      }
      await exec.query(
        `update task set state=$2,assignee_person_id=$3,prev_state=$4,suspend_reason=$5,next_action=$6,next_action_at=$7,
      rework_due_at=case when $8='return' then $9::timestamptz else rework_due_at end,is_required=case when $8 in ('cancel','replace_canceled') and $10::boolean then false else is_required end,started_at=case when $8='start' then coalesce(started_at,now()) else started_at end,version=version+1,updated_at=now() where id=$1`,
        [
          id,
          next,
          assignee,
          action === "suspend" ? row.state : null,
          action === "suspend" ? reason : null,
          nextAction,
          nextAt,
          action,
          action === "return" ? dateInput(input.rework_due_at) : null,
          !!reviewMeta.replacement_task_id,
        ],
      );
      if (action === "start" && row.request_id) {
        await exec.query(
          "update request set work_execution_required=true,work_started_at=coalesce(work_started_at,now()),version=version+1 where id=$1",
          [row.request_id],
        );
      }
      const [updated] = await exec.query<TaskRow>(
        `${TASK_SELECT} where t.id=$1`,
        [id],
      );
      await taskLog(deps, exec, actor, updated!, action, row.state, reason, {
        previous_assignee_id: row.assignee_person_id,
        assignee_person_id: assignee,
        ...reviewMeta,
      });
      if (row.common_work_id) {
        await syncCommonWork(deps, exec, actor, row.common_work_id);
      }
      return publicTask(updated!);
    }, async () => {
      await requireTask(exec, actor, id, permission);
    })
  );
}
