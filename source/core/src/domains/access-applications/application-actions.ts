import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { enqueueNoticeBatch, recipientActor } from "../notifications/service.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { startTimer } from "../registry/time.ts";
import { checkVersion } from "../requests/fsm.ts";
import { idempotent } from "../requests/service.ts";
import { canHandleGateApplication } from "./gate-access.ts";
import { canManageGate, requireGateCard, type GateCard } from "./gate-queries.ts";
import { parseGateDateTime, parseGateId } from "./gate-input.ts";
import { listGateStaff } from "./gate-settings.ts";

export type ApplicationAction = "message" | "clarify" | "answer" | "result" | "confirm" | "return" |
  "cancel" | "request_cancel" | "decline_cancel" | "reject" | "admin_close";

export function applicationActions(actor: Actor, card: GateCard): ApplicationAction[] {
  const state = card.state;
  if (state === "draft" || ["closed","canceled","rejected"].includes(state)) return [];
  if (card.author_person_id === actor.person.id) {
    const actions: ApplicationAction[] = ["message", "cancel"];
    if (state === "need_clarification") actions.push("answer");
    if (state === "awaiting_confirmation") actions.push("confirm", "return");
    return actions;
  }
  const manages = canManageGate(actor, card.building_id);
  const assigned = card.assigned_person_id === actor.person.id &&
    canHandleGateApplication(actor, card.building_id, actor.person.isTest);
  if (!manages && !assigned) return [];
  const actions: ApplicationAction[] = ["message"];
  const processing = (state === "in_work" || state === "rework") && assigned;
  if (processing) actions.push("clarify", "result");
  if ((manages && state !== "awaiting_confirmation") || (processing && card.kind === "gate_opening")) actions.push("reject");
  if (manages && state === "awaiting_confirmation" && card.manager_review_due) actions.push("admin_close");
  if (actor.assignments.some(assignment => assignment.role === "chairman")) actions.push("cancel");
  return actions;
}

const nextState: Partial<Record<ApplicationAction, string>> = {
  clarify: "need_clarification", result: "awaiting_confirmation", confirm: "closed",
  return: "rework", cancel: "canceled", reject: "rejected", admin_close: "closed",
};

const residentActionNotice: Partial<Record<ApplicationAction, string>> = {
  clarify: "notices.access_application.clarification",
  result: "notices.access_application.result",
  cancel: "notices.access_application.canceled",
  reject: "notices.access_application.rejected",
};

export async function performApplicationAction(
  deps: RegistryDeps, actor: Actor, id: string, requestedAction: ApplicationAction,
  expectedVersion: unknown, rawText: unknown, key: unknown,
  details?: { gate_outcome?: unknown; gate_opened_at?: unknown },
) {
  const action = requestedAction === "request_cancel" ? "cancel" : requestedAction;
  const body = typeof rawText === "string" ? rawText.trim() : "";
  return deps.db.transaction(async exec => {
    const authorize = () => requireGateCard(exec, actor, id, { lock: true });
    return idempotent(exec, actor, "access-application.action", key, { id, action: requestedAction, expectedVersion, body, details }, async () => {
      const card = await authorize();
      checkVersion(card.version, expectedVersion);
      const author = card.author_person_id === actor.person.id;
      if (requestedAction === "request_cancel" && !author) throw new ApiError("INVALID_TRANSITION");
      if (!applicationActions(actor, card).includes(action)) throw new ApiError("INVALID_TRANSITION");
      const openingRecorded = action === "result" && card.kind === "gate_opening" && details?.gate_outcome === "opened";
      if (!body && !openingRecorded && !["confirm","cancel"].includes(action)) {
        throw new ApiError("VALIDATION_FAILED", "Заполните сообщение или причину");
      }
      if (body.length > 10000) throw new ApiError("VALIDATION_FAILED");
      if (action === "result" && card.kind === "entrance_pass") {
        const [photo] = await exec.query(
          "select id from attachment where access_application_id=$1 and status='complete' and discarded_at is null limit 1", [id],
        );
        if (!photo) throw new ApiError("INVALID_TRANSITION", "Фотография получателя ещё не сохранена");
      }
      let gateOutcome: "opened" | "not_opened" | null = null;
      let openedAt: string | null = null;
      if (action === "result" && card.kind === "gate_opening") {
        if (details?.gate_outcome !== "opened" && details?.gate_outcome !== "not_opened") {
          throw new ApiError("VALIDATION_FAILED", "Укажите, был ли открыт шлагбаум");
        }
        gateOutcome = details.gate_outcome;
        if (gateOutcome === "opened") {
          openedAt = details.gate_opened_at === undefined ? new Date().toISOString()
            : parseGateDateTime(details.gate_opened_at, "Укажите время открытия шлагбаума");
          if (Date.parse(openedAt) > Date.now()) throw new ApiError("VALIDATION_FAILED", "Время открытия ещё не наступило");
        }
      }
      const state = openingRecorded ? "closed" : action === "answer" ? card.clarification_state ?? "in_work" : nextState[action] ?? card.state;
      const clarification = action === "clarify" ? card.state : state === "need_clarification" ? card.clarification_state : null;
      const authorCanceled = action === "cancel" && author;
      const message = authorCanceled && !body ? "Заявка отменена инициатором" : body;
      const resultVersion = card.result_version + (action === "result" ? 1 : 0);
      if (message || gateOutcome) await exec.query(
        `insert into access_application_message(application_id,author_person_id,action,text,result_version,gate_outcome,gate_opened_at)
         values($1,$2,$3,$4,$5,$6,$7)`,
        [id, actor.person.id, action, message, action === "result" ? resultVersion : null, gateOutcome, openedAt],
      );
      await exec.query(
        `update access_application set state=$2,clarification_state=$3,cancellation_requested=$4,
          result_version=$5,version=version+1 where id=$1`,
        [id, state, clarification, card.cancellation_requested && isOpenApplication(state), resultVersion],
      );
      if (action === "result" && state === "awaiting_confirmation") {
        await startTimer(exec, "author_reminder", id, "access-application:author");
        await startTimer(exec, "request_admin_close_wait", id, "access-application:manager");
      } else if (card.state === "awaiting_confirmation" && state !== card.state) {
        await exec.query(
          `update timer set state='canceled' where entity_id=$1 and state='pending'
            and stage in ('access-application:author','access-application:manager')`, [id],
        );
      }
      await recordAudit(deps, exec, actor, `access_application.${action}`, "access_application", id,
        card.building_id ? [card.building_id] : [], { state: card.state, version: card.version },
        { state, version: card.version + 1, result_version: resultVersion },
        authorCanceled ? "Отмена инициатором" : undefined);
      const partner = actor.person.id === card.author_person_id ? card.assigned_person_id : card.author_person_id;
      if (partner) {
        const staff = partner !== card.author_person_id;
        await enqueueNoticeBatch(exec, [{
          personId: partner, key: `access-application:${id}:${card.version + 1}`, type: "access_application",
          accessApplicationId: id, isTest: actor.person.isTest, audience: staff ? "staff" : "resident",
          bot: staff ? "worker" : "resident",
          template: openingRecorded ? "notices.access_application.gate_opened"
            : (staff ? undefined : residentActionNotice[action]) ?? "notices.access_application.updated",
          vars: { number: card.number },
        }]);
      }
      return { id, state, version: card.version + 1, result_version: resultVersion };
    }, async () => { await authorize(); });
  });
}

export async function applicationAssignees(deps: RegistryDeps, actor: Actor, id: string) {
  const card = await requireGateCard(deps.db, actor, id);
  if (!canManageGate(actor, card.building_id) || !isOpenApplication(card.state)) throw new ApiError("FORBIDDEN");
  return (await listGateStaff(deps.db)).filter(person => person.is_test === actor.person.isTest);
}

export function isOpenApplication(state: string) {
  return !["draft","closed","canceled","rejected"].includes(state);
}

export async function reassignApplication(
  deps: RegistryDeps, actor: Actor, id: string, expectedVersion: unknown, person: unknown, reasonInput: unknown, key: unknown,
) {
  const personId = parseGateId(person, "Выберите исполнителя");
  const reason = typeof reasonInput === "string" ? reasonInput.trim() : "";
  if (!reason || reason.length > 1000) throw new ApiError("VALIDATION_FAILED", "Укажите причину смены исполнителя");
  return deps.db.transaction(async exec => {
    const authorize = async () => {
      const app = await requireGateCard(exec, actor, id, { lock: true });
      if (!canManageGate(actor, app.building_id) || !isOpenApplication(app.state)) throw new ApiError("FORBIDDEN");
      return app;
    };
    return idempotent(exec, actor, "access-application.reassign", key, { id, personId, expectedVersion, reason }, async () => {
      const app = await authorize();
      checkVersion(app.version, expectedVersion);
      const assignee = await recipientActor(exec, personId);
      if (!canHandleGateApplication(assignee, app.building_id, actor.person.isTest)) {
        throw new ApiError("VALIDATION_FAILED", "У исполнителя нет доступа к заявке");
      }
      if (app.assigned_person_id === personId) return { id, version: app.version };
      await exec.query(
        `update access_application set assigned_person_id=$2,version=version+1,
          manual_after_expiry=manual_after_expiry or ((kind='gate_opening' or reserve_escalation) and reaction_due_at<=clock_timestamp())
          where id=$1`, [id, personId],
      );
      await recordAudit(deps, exec, actor, "access_application.reassign", "access_application", id,
        app.building_id ? [app.building_id] : [], { assigned_person_id: app.assigned_person_id },
        { assigned_person_id: personId, version: app.version + 1 }, reason);
      await enqueueNoticeBatch(exec, [{
        personId, key: `access-application:${id}:assigned:${app.version + 1}`, accessApplicationId: id,
        type: "access_application", audience: "staff", bot: "worker", isTest: actor.person.isTest,
        template: app.state === "new" ? "notices.access_application.pass_assigned" : "notices.access_application.updated",
        vars: { number: app.number },
      }]);
      return { id, version: app.version + 1 };
    }, async () => { await authorize(); });
  });
}
