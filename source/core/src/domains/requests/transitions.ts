import { recordReportResponse } from "../reports/history.ts";
import { startConfirmationTimers } from "./timers.ts";
import { cancelParentTasks } from "../tasks/cancellation.ts";
import { lockRequestWorks, requestResultSnapshot, selectResultReport } from "../tasks/results.ts";
import { requestRegisteredNotice, requestStatusNotice } from "./notices.ts";
import { canAskTaskClarification, requireTask } from "../tasks/access.ts";
import type { Actor } from "../../pdp/types.ts";
import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { invalid, jsonValue, type Row } from "../registry/validation.ts";
import { ruleDeadline } from "../registry/time.ts";
import { type RequestRow, requireRequest, validateLocation } from "./access.ts";
import { checkVersion, CLOSED_STATES, nextState } from "./fsm.ts";
import { content } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { log, event, inform, informManagers, register } from "./lifecycle.ts";
import { publicRequest } from "./queries.ts";

export async function transitionRequest(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  input: Row,
  key?: string,
): Promise<Row> {
  return deps.db.transaction((exec) => transitionRequestInTransaction(deps, exec, actor, id, input, key));
}

export async function askTaskClarification(
  deps: RegistryDeps,
  actor: Actor,
  taskId: string,
  input: Row,
  key: unknown,
) {
  return deps.db.transaction(exec => idempotent(
    exec,
    actor,
    `task:${taskId}:clarification`,
    key,
    input,
    async () => {
      const initial = await requireTask(exec, actor, taskId, "task.execute");
      if (!initial.request_id) throw new ApiError("INVALID_TRANSITION");
      const [request] = await exec.query<RequestRow>("select * from request where id=$1 for update", [initial.request_id]);
      const task = await requireTask(exec, actor, taskId, "task.execute", true);
      if (!request || !await canAskTaskClarification(exec, actor, task, request)) {
        throw new ApiError("FORBIDDEN", "Уточнение по этому заданию недоступно");
      }
      const question = content(input.question, "конкретный вопрос");
      await transitionRequestInTransaction(deps, exec, actor, request.id, {
        action: "ask_clarification",
        expected_version: request.version,
        reason: question,
        payload: { question, source_task_id: task.id },
      }, undefined, request);
      return { requested: true };
    },
    () => requireTask(exec, actor, taskId, "task.execute"),
  ));
}

/** Составные операции используют уже открытую транзакцию. */
export async function transitionRequestInTransaction(
  deps: RegistryDeps,
  exec: DbExecutor,
  actor: Actor,
  id: string,
  input: Row,
  key?: string,
  authorizedTaskClarification?: RequestRow,
): Promise<Row> {
    const operation = async () => {
      const action = content(input.action, "действие");
      const authorActions = [
        "submit",
        "answer_clarification",
        "confirm_result",
        "return_result",
        "reopen",
        "cancel_request",
        "appeal_reject",
      ];
      const permission = action === "answer_clarification"
        ? "request.comment"
        : authorActions.includes(action)
        ? "request.author"
        : "request.manage";
      if (["submit_result", "confirm_result", "admin_close"].includes(action)) {
        await lockRequestWorks(exec, id);
      }
      const row = action === "ask_clarification" && authorizedTaskClarification?.id === id
        ? authorizedTaskClarification
        : await requireRequest(exec, actor, id, permission, true);
      checkVersion(row.version, input.expected_version);
      let state = nextState(row.state, action);
      const p = input.payload && typeof input.payload === "object" &&
          !Array.isArray(input.payload)
        ? input.payload as Row
        : {};
      const reason = typeof input.reason === "string"
        ? input.reason.trim()
        : null;
      const needReason = [
        "ask_clarification",
        "resolve_clarification",
        "hold",
        "resume",
        "return_result",
        "reopen",
        "admin_close",
        "withdraw_report",
        "cancel_request",
        "approve_cancel",
        "reject_cancel",
        "reject",
        "appeal_reject",
        "uphold_appeal",
      ].includes(action);
      if (needReason) content(reason, "причину");
      if (
        action === "uphold_appeal" &&
        !actor.assignments.some((a) => a.role === "chairman")
      ) throw new ApiError("FORBIDDEN");
      if (action === "submit") {
        content(row.description, "описание");
        await validateLocation(exec, actor, row.author_person_id, row);
        const next = await register(exec, row);
        await log(deps, exec, actor, next, "submitted", row.state);
        await event(exec, next, "request.created");
        await inform(
          exec,
          next,
          requestRegisteredNotice(next),
          `${id}:created`,
          false,
          false,
          // Дубль о регистрации подавляется: автор уже получил синхронную
          // реплику «Обращение ... зарегистрировано» из /sendrequest.
          actor.person.id,
        );
        await informManagers(
          exec,
          next,
          requestStatusNotice(next),
          `${id}:queue`,
        );
        return next;
      }
      if (["start_work", "plan_rework"].includes(action)) {
        content(p.plan, "план/ответственного за подготовку ответа");
      }
      const needsWork = row.kind === "request" ||
        row.work_execution_required === true;
      const checkingResult = ["confirm_result", "admin_close"].includes(action);
      const submittingResult = action === "submit_result";
      let savedPayload: Row | undefined;
      if (checkingResult) {
        const [active] = await exec.query(
          "select payload from request_confirmation where request_id=$1 and version=$2 and superseded_at is null",
          [id, row.confirmation_version],
        );
        savedPayload = active ? jsonValue<Row>(active.payload) : undefined;
      }
      if (submittingResult) {
        content((p.confirmation_payload as Row | undefined)?.summary, "итоговый ответ жителю");
        await cancelParentTasks(deps, exec, actor, "request", id, "Отправлен итоговый ответ", "request_result_sent");
      }
      const workSnapshot = submittingResult || checkingResult
        ? await requestResultSnapshot(exec, id, needsWork, submittingResult || savedPayload?.allow_canceled_local_tasks === true)
        : { task_report_ids: [], task_results: [], document_versions: [] };
      if (checkingResult) {
        const saved = savedPayload?.task_report_ids;
        if (
          !Array.isArray(saved) ||
          JSON.stringify([...saved].sort()) !==
            JSON.stringify([...workSnapshot.task_report_ids].sort())
        ) {
          throw new ApiError(
            "CONCURRENT_MODIFICATION",
            "Комплект результата изменился: отзовите и передайте результат заново",
          );
        }
      }
      let confirmation = row.confirmation_version;
      if (submittingResult) {
        const payload = p.confirmation_payload as Row;
        if (
          (payload?.document_version_ids as unknown[] | undefined)?.length
        ) invalid("Состав комплекта документов формируется сервером");
        if (
          payload?.task_report_ids !== undefined &&
          (!Array.isArray(payload.task_report_ids) ||
            JSON.stringify([...payload.task_report_ids].sort()) !==
              JSON.stringify(
                [...(workSnapshot.task_report_ids as string[])].sort(),
              ))
        ) invalid("Состав отчётов не совпадает с принятым объёмом");
        const selectedReportId = await selectResultReport(exec, actor, row, payload.selected_task_report_id);
        confirmation++;
        const wait = await ruleDeadline(exec, "request_admin_close_wait");
        await exec.query(
          "insert into request_confirmation(request_id,version,payload,admin_close_after) values ($1,$2,$3::text::jsonb,$4)",
          [
            id,
            confirmation,
            JSON.stringify({
              summary: payload.summary,
              allow_canceled_local_tasks: true,
              document_version_ids: [],
              ...workSnapshot,
              ...(selectedReportId ? { selected_task_report_id: selectedReportId } : {}),
            }),
            wait.due.toISOString(),
          ],
        );
      }
      if (action === "submit_result") await startConfirmationTimers(exec,id,confirmation);
      if (action === "confirm_result") {
        if (p.confirmation_version !== row.confirmation_version) {
          throw new ApiError(
            "CONCURRENT_MODIFICATION",
            "Версия результата устарела",
          );
        }
        const rows = await exec.query(
          "update request_confirmation set confirmed_at=now(),confirmed_by=$3 where request_id=$1 and version=$2 and superseded_at is null and confirmed_at is null returning version",
          [id, confirmation, actor.person.id],
        );
        if (!rows.length) throw new ApiError("CONCURRENT_MODIFICATION");
      }
      if (action === "reopen") {
        if (
          !row.reopen_until ||
          new Date(String(row.reopen_until)).getTime() < Date.now()
        ) {
          throw new ApiError(
            "INVALID_TRANSITION",
            "Окно повторного открытия истекло: создайте связанное обращение",
          );
        }
      }
      if (action === "admin_close") {
        const [snap] = await exec.query<{ admin_close_after: string }>(
          "select admin_close_after from request_confirmation where request_id=$1 and version=$2",
          [id, confirmation],
        );
        const deadline = snap?.admin_close_after
          ? new Date(snap.admin_close_after)
          : null;
        const [active] = await exec.query(
          "select 1 from connection where person_id=$1 and status='active' and ($2::uuid is null or premises_id=$2)",
          [row.author_person_id, row.premises_id],
        );
        if (active && (!deadline || deadline.getTime() > Date.now())) {
          throw new ApiError(
            "INVALID_TRANSITION",
            "Срок ожидания автора ещё не истёк",
          );
        }
        content(p.verification_method, "способ проверки");
        content(p.verification_materials, "материалы проверки");
      }
      if (action === "hold") {
        content(p.responsible_person_id, "ответственного");
        const eligible = await exec.query(
          `select 1 from staff_assignment a join person n on n.id=a.person_id where a.person_id=$1 and n.is_test=$2 and n.status='active' and a.status='active' and a.role in ('root_admin','chairman','administrator','deputy') and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now())`,
          [p.responsible_person_id, row.is_test],
        );
        if (
          !eligible.length ||
          p.responsible_person_id === row.complaint_subject_person_id
        ) invalid("Ответственный не имеет доступа к обращению");
        if (
          typeof p.next_action_at !== "string" ||
          !Number.isFinite(Date.parse(p.next_action_at)) ||
          Date.parse(p.next_action_at) <= Date.now()
        ) invalid("Нужна будущая дата следующего действия");
      }
      if (action === "cancel_request" && !row.work_started_at) {
        state = "canceled";
      }
      if (
        ["approve_cancel", "reject_cancel"].includes(action) &&
        !row.cancel_request
      ) throw new ApiError("INVALID_TRANSITION", "Нет запроса отмены");
      if (action === "approve_cancel" && row.work_started_at) {
        content(
          p.stop_resolution,
          "основание остановки и урегулирования обязательств",
        );
      }
      if (action === "reject" && row.work_started_at) {
        content(p.stop_resolution, "остановку начатых работ и обязательства");
      }
      const rejectRoute = action === "reject" && p.route != null
        ? content(p.route, "дальнейший маршрут")
        : null;
      if (action === "uphold_appeal" && !row.appeal_by_chairman) {
        throw new ApiError("INVALID_TRANSITION", "Нет оспаривания автора");
      }
      if (["return_result", "reopen", "withdraw_report"].includes(action)) {
        await exec.query(
          "update request_confirmation set superseded_at=now() where request_id=$1 and version=$2",
          [id, confirmation],
        );
        await exec.query(
          "update rating set withdrawn_at=now() where request_id=$1",
          [id],
        );
      }
      if (["canceled", "rejected"].includes(state)) {
        await cancelParentTasks(
          deps,
          exec,
          actor,
          "request",
          id,
          reason ?? "Обращение прекращено",
        );
      }
      const reopenUntil = state === "closed"
        ? (await ruleDeadline(exec, "request_reopen")).due.toISOString()
        : null;
      const [next] = await exec.query<RequestRow>(
        `update request set state=$2,version=version+1,updated_at=now(),confirmation_version=$3,
    assigned_admin_person_id=case when $4='start_review' then $5 when $4='hold' then $10::uuid else assigned_admin_person_id end,
    prev_state=case when $4 in ('hold','ask_clarification') then state else prev_state end,
    clarification_question=case when $4='ask_clarification' then $6 else clarification_question end,
    hold_reason=case when $4='hold' then $6 else hold_reason end,
    next_action_at=case when $4='hold' then $7::timestamptz when $4='resume' then null else next_action_at end,
    next_action_reminded_at=case when $4='hold' then null else next_action_reminded_at end,
    reopen_until=case when $2='closed' then $9::timestamptz else reopen_until end,
    work_execution_required=work_execution_required or ($4 in ('start_work','plan_rework') and kind='request'),
    work_started_at=case when $4 in ('start_work','plan_rework') then coalesce(work_started_at,now()) else work_started_at end,
    close_method=case when $4='confirm_result' then 'author' when $4='admin_close' then 'administrative' else close_method end,
    closed_at=case when $2='closed' then now() else closed_at end,closed_by=case when $2='closed' then $5 else closed_by end,
    cancel_request=case when $4='cancel_request' and $2<>'canceled' then $8::text::jsonb when $4 in ('approve_cancel','reject_cancel') then null else cancel_request end,
    reject_reason=case when $4='reject' then $6 else reject_reason end,
    appeal_by_chairman=case when $4='appeal_reject' then $8::text::jsonb when $4='uphold_appeal' then null else appeal_by_chairman end
    where id=$1 returning *`,
        [
          id,
          state,
          confirmation,
          action,
          actor.person.id,
          action === "ask_clarification"
            ? content(p.question ?? reason)
            : reason,
          p.next_action_at ?? null,
          JSON.stringify({ reason, payload: p, actor: actor.person.id }),
          reopenUntil,
          p.responsible_person_id ?? null,
        ],
      );
      let statusMessage: { id: string; text: string } | undefined;
      if (
        [
          "ask_clarification",
          "answer_clarification",
          "submit_result",
          "start_work",
          "plan_rework",
          "reject",
        ].includes(action)
      ) {
        const text = action === "submit_result"
          ? String((p.confirmation_payload as Row).summary)
          : action === "ask_clarification"
          ? content(p.question ?? reason, "конкретный вопрос")
          : action === "answer_clarification"
          ? content(p.answer ?? reason, "ответ")
          : action === "reject"
          ? [reason, rejectRoute].filter(Boolean).join("\n")
          : String(p.plan);
        const previous = p.existing_message_id
          ? await exec.query(
            "select id from message where id=$1 and request_id=$2 and author_person_id=$3 and channel='resident' and created_at >= $4",
            [p.existing_message_id, id, actor.person.id, row.updated_at],
          )
          : [];
        if (p.existing_message_id && !previous.length) {
          invalid("Недоступное сообщение ответа");
        }
        if (!previous.length) {
          const messageId=crypto.randomUUID();
          await exec.query(
            "insert into message(id,request_id,channel,author_person_id,text,source) values ($1,$2,'resident',$3,$4,$5)",
            [messageId,id,actor.person.id,text,p.source??"web"],
          );
          if(action!=="answer_clarification")await recordReportResponse(exec,id,messageId);
          if (["ask_clarification", "answer_clarification", "submit_result", "reject"].includes(action)) {
            statusMessage = { id: messageId, text };
          }
        }
        if (action !== "answer_clarification") {
          await exec.query(
            "update request set first_response_at=coalesce(first_response_at,now()) where id=$1",
            [id],
          );
          await exec.query("update timer set state='canceled',canceled_at=now() where entity_id=$1 and stage='request_first_response' and state='pending'",[id]);
        }
      }
      if (state !== "awaiting_confirmation") await exec.query("update timer set state='canceled',canceled_at=now() where entity_id=$1 and state='pending' and (stage like 'request_author_reminder:%' or stage like 'request_admin_check:%')",[id]);
      if (CLOSED_STATES.includes(state)) {
        await exec.query(
          "update timer set state='canceled',canceled_at=now() where entity_id=$1 and state='pending' and stage like 'request_%'",
          [id],
        );
      }
      await log(deps, exec, actor, next!, action, row.state, reason, {
        payload: p,
      });
      await event(exec, next!, "request.state_changed");
      const notice = requestStatusNotice(next!, statusMessage);
      await inform(
        exec,
        next!,
        notice,
        `${id}:state:${next!.version}`,
        true,
        ["ask_clarification","submit_result","reject","cancel_request","approve_cancel","reject_cancel"].includes(action),
        undefined,
        statusMessage?.id,
      );
      await informManagers(
        exec,
        next!,
        notice,
        `${id}:managers:${next!.version}`,
        undefined,
        statusMessage?.id,
      );
      return publicRequest(exec, actor, next!);
    };
    return input.action === "submit"
      ? idempotent(
        exec,
        actor,
        `requests/${id}/submit`,
        key,
        input,
        operation,
        () => requireRequest(exec, actor, id, "request.author"),
      )
      : operation();
}
