import { lockCommonParents, managesArea, requireCommon, syncCommonWork } from "./common.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { invalid, jsonValue, type Row } from "../registry/validation.ts";
import { requireRequest } from "../requests/access.ts";
import { content, dateInput } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { checkVersion, CLOSED_STATES } from "../requests/fsm.ts";
import { requireTask, type TaskRow } from "./access.ts";
import { taskLog } from "./log.ts";
import { evidenceInput, validateAssignee } from "./input.ts";

export interface TaskTemplateSnapshot { id: string; version: number; blueprint: Row }
export async function createTask(
  deps: RegistryDeps,
  actor: Actor,
  input: Row,
  key: unknown,
  templateSnapshot?: TaskTemplateSnapshot,
): Promise<TaskRow> {
  return deps.db.transaction((exec) =>
    idempotent(exec, actor, "tasks:create", key, templateSnapshot ? { input, templateSnapshot } : input, async () => {
      return createTaskInTransaction(deps, exec, actor, input, templateSnapshot);
    }, async (row) => {
      await requireTask(exec, actor, row.id, "task.manage");
    })
  );
}

/** Создание с теми же проверками и уведомлениями внутри бизнес-транзакции. */
export async function createTaskInTransaction(
  deps: RegistryDeps,
  exec: DbExecutor,
  actor: Actor,
  input: Row,
  templateSnapshot?: TaskTemplateSnapshot,
): Promise<TaskRow> {
      if (!!input.request_id === !!input.common_work_id) {
        invalid("Укажите обращение или общую работу");
      }
      const request = input.request_id
        ? await requireRequest(
          exec,
          actor,
          content(input.request_id),
          "request.manage",
          true,
        )
        : null;
      const work = input.common_work_id
        ? await requireCommon(exec, actor, content(input.common_work_id), true)
        : null;
      if (work) await lockCommonParents(exec, work.id);
      if (
        (request &&
          (CLOSED_STATES.includes(request.state) ||
            request.state === "awaiting_confirmation")) ||
        (work && ["completed", "canceled"].includes(work.state))
      ) {
        invalid(
          "Нельзя добавить задание к завершённому или переданному результату",
        );
      }
      if (work && input.access_required === true) {
        invalid("Доступ к помещению оформляется локальным заданием обращения");
      }
      let definition = input;
      let templateId: string | null = null,
        templateVersion: number | null = null;
      if (templateSnapshot) {
        // Только доверенный снимок очереди; HTTP-обработчики этот аргумент не передают.
        definition = templateSnapshot.blueprint;
        templateId = templateSnapshot.id;
        templateVersion = templateSnapshot.version;
      } else if (input.template_id) {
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
        const buildings = work?.building_ids ??
          (request?.building_id ? [request.building_id] : []);
        if (
          !template.active || !buildings.length ||
          buildings.some((id) => !(template.buildings as string[]).includes(id))
        ) invalid("Шаблон недоступен для объекта задания");
        definition = jsonValue<Row>(template.blueprint);
        templateId = String(template.id);
        templateVersion = Number(template.version);
      }
      const required = evidenceInput(definition.required_evidence);
      const assignee = input.assignee_person_id
        ? content(input.assignee_person_id)
        : null;
      if (input.start_conditions != null) {
        invalid("Условия платных услуг подключаются в VS-6");
      }
      for (
        const name of ["is_required", "access_required"]
      ) {
        if (input[name] !== undefined && typeof input[name] !== "boolean") {
          invalid(`Некорректное ${name}`);
        }
      }
      const dependencyId = input.depends_on_task_id
        ? content(input.depends_on_task_id)
        : null;
      if (dependencyId) {
        const dependency = await requireTask(
          exec,
          actor,
          dependencyId,
          "task.manage",
        );
        if (
          dependency.request_id !== (request?.id ?? null) ||
          dependency.common_work_id !== (work?.id ?? null) ||
          dependency.state === "canceled"
        ) {
          invalid(
            "Предшествующее задание должно относиться к тому же обращению и не быть отменено",
          );
        }
      }
      const [saved] = await exec.query<TaskRow>(
        `insert into task(request_id,title,instruction,due_at,is_test,created_by,required_evidence,is_required,access_required,depends_on_task_id,common_work_id,template_id,template_version)
      values ($1,$2,$3,$4,$5,$6,$7::text::jsonb,$8,$9,$10,$11,$12,$13) returning *`,
        [
          request?.id ?? null,
          content(definition.title),
          content(definition.instruction),
          dateInput(input.due_at),
          actor.person.isTest,
          actor.person.id,
          JSON.stringify(required),
          input.is_required !== false,
          input.access_required === true,
          dependencyId,
          work?.id ?? null,
          templateId,
          templateVersion,
        ],
      );
      let row = {
        ...saved!,
        building_ids: work?.building_ids ??
          (request?.building_id ? [request.building_id] : []),
      };
      if (assignee) {
        await validateAssignee(exec, row, assignee);
        await exec.query(
          "update task set assignee_person_id=$2,state='awaiting_acceptance' where id=$1",
          [row.id, assignee],
        );
        row = {
          ...row,
          assignee_person_id: assignee,
          state: "awaiting_acceptance",
        };
      }
      await taskLog(
        deps,
        exec,
        actor,
        row,
        assignee ? "assigned" : "created",
        null,
      );
      if (work) await syncCommonWork(deps, exec, actor, work.id);
      return row;

}

// Совместимость с прежними импортами. Внутри ядра используем модули напрямую.
export { dateInput } from "../../validation.ts";
export { taskLog } from "./log.ts";

export { evidenceInput } from "./input.ts";

export { getTask, listTasks, listWorkerTasks, taskAssignees } from "./queries.ts";

export { transitionTask } from "./transitions.ts";
