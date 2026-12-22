import { lockAudience } from "../registry/audience-lock.ts";
import { templateNotice } from "../../templates/notice.ts";
import { notifyPerson } from "./notifications.ts";
import { label, premiseLabels } from "../../locales/registry.ts";
import {
  jsonValue,
  normalizePhone,
  text,
  validateConnectionRole,
  type Row,
} from "../registry/validation.ts";
import { initialStage, reviewers } from "./routing.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import { requireBuilding } from "../registry/access.ts";
import { getPremises, recordAudit, type RegistryDeps } from "../registry/service.ts";
import { startTimer } from "../registry/time.ts";

async function notifyRegistrationReviewers(exec: DbExecutor, row: Row, fullName: string, stage: string, buildingId: string | null) {
  const recipients = stage === "owner"
    ? (await exec.query<{ person_id: string }>("select person_id from connection where premises_id=$1 and role='owner' and status='active'", [row.premises_id])).map(r => r.person_id)
    : await reviewers(exec, buildingId, stage, Boolean(row.is_test));
  for (const reviewer of recipients) {
    await notifyPerson(exec, reviewer,
      templateNotice("notices.registrations_service_submit_registration_2", { fullname: fullName, premisetext: "", premisetextkk: "" }),
      `${row.id}:revision:${row.version}:${reviewer}`,
      { bot: stage === "owner" ? "resident" : "worker", buildingIds: buildingId ? [buildingId] : [], isTest: Boolean(row.is_test),
        registrationAccess: { premisesId: row.premises_id ? String(row.premises_id) : null, role: stage } });
  }
}
/** Снимок явного согласия, установленный сервером после проверки версии условий. */
export interface RegistrationConsent {
  version: string;
  acceptedAt: string;
}

/** Предложение исправлений не меняет действующие person/profile до одобрения. */
export async function reviseRegistration(
  deps: RegistryDeps, exec: DbExecutor, actor: Actor | null, row: Row, input: Row,
): Promise<Row> {
  if (row.superseded_by || row.state === "withdrawn" || (row.total_due_at && row.state !== "approved") ||
    !["approved", "pending_review", "need_clarification", "rejected"].includes(String(row.state)))
    throw new ApiError("INVALID_TRANSITION");
  if (!Number.isInteger(input.expected_version) || input.expected_version !== row.version)
    throw new ApiError("CONCURRENT_MODIFICATION");
  const draft = {
    ...jsonValue<Row>(row.draft), full_name: text(input, "full_name"),
    phone_e164: normalizePhone(input.phone_e164), language: input.language,
  };
  if (!["ru", "kk"].includes(String(draft.language))) throw new ApiError("VALIDATION_FAILED");
  const premises = row.premises_id ? await getPremises(exec, String(row.premises_id)) : null;
  const stage = row.review_stage === "owner" && row.state !== "approved" && !row.confirmed_draft
    ? "owner" : await initialStage(exec, premises ? String(premises.building_id) : null, Boolean(row.is_test));
  await exec.query("update timer set state='canceled' where entity_id=$1 and state='pending'", [row.id]);
  const due = await startTimer(exec, stage === "owner" ? "tenant_wait" : "registration_stage", String(row.id), stage);
  const [updated] = await exec.query<Row>(
    "update registration set confirmed_draft=case when state='approved' and confirmed_draft is null then draft else confirmed_draft end,draft=$2::text::jsonb,state='pending_review',review_stage=$3,stage_due_at=$4,total_due_at=null,dispute_checker_id=null,overdue_at=null,decided_reason=null,updated_at=now() where id=$1 returning *",
    [row.id, JSON.stringify(draft), stage, due.toISOString()],
  );
  if (actor) await recordAudit(deps, exec, actor, "registration.edit", "registration", String(row.id),
    premises ? [String(premises.building_id)] : [], { state: row.state }, { state: "pending_review" },
    typeof input.reason === "string" ? input.reason : undefined);
  await notifyRegistrationReviewers(exec, row, String(draft.full_name), stage, premises ? String(premises.building_id) : null);
  return updated!;
}
export async function submitRegistration(
  deps: RegistryDeps,
  actor: Actor | null,
  input: Row,
  telegramId?: string,
  consent?: RegistrationConsent,
): Promise<Row> {
  const fullName = text(input, "full_name"),
    phone = normalizePhone(input.phone_e164);
  if (!["ru", "kk"].includes(String(input.language)))
    throw new ApiError("VALIDATION_FAILED", "Выберите ru/kk");
  const adminSubmission = input.person_id !== undefined;
  const hasPremises =
    input.premises_id !== undefined && input.premises_id !== null &&
    String(input.premises_id).trim() !== "";
  const requiresConsent = !input.registration_id && (!hasPremises || !actor || adminSubmission);
  if (requiresConsent && input.consent !== true)
    throw new ApiError(
      "VALIDATION_FAILED",
      "Подтвердите согласие на обработку данных",
    );
  const draft = {
    full_name: fullName, phone_e164: phone, language: input.language,
    ...(requiresConsent ? {
      consent: true, terms_version: consent?.version ?? "registration-v1",
      ...(consent ? { consent_at: consent.acceptedAt } : {}),
    } : {}),
  };
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    if (adminSubmission && !hasPremises)
      throw new ApiError("VALIDATION_FAILED", "Укажите помещение анкеты");
    let premises: Row | null = null;
    if (hasPremises) {
      premises = await getPremises(exec, text(input, "premises_id"));
      if (premises.is_test !== (actor?.person.isTest ?? false))
        throw new ApiError("NOT_FOUND");
      if (premises.status !== "active")
        throw new ApiError("VALIDATION_FAILED", "Помещение архивировано");
      validateConnectionRole(String(premises.kind), input.role);
    }
    if (!actor && !telegramId) throw new ApiError("UNAUTHENTICATED");
    if (adminSubmission) requireBuilding(actor!, String(premises!.building_id));
    let personId = adminSubmission
      ? text(input, "person_id")
      : (actor?.person.id ?? null);
    let reactivating = false;
    if (personId) {
      const [person] = await exec.query<Row>(
        "select id,is_test,status from person where id=$1 for update",
        [personId],
      );
      if (
        !person ||
        person.is_test !== (actor?.person.isTest ?? false) ||
        person.status !== "active"
      )
        throw new ApiError("NOT_FOUND");
    }
    const owners = premises
      ? await exec.query<Row>(
          `select c.person_id from connection c join profile pr on pr.person_id=c.person_id and pr.archived_at is null join person n on n.id=c.person_id where c.premises_id=$1 and c.role='owner' and c.status='active' and n.is_test=$2`,
          [premises.id, actor?.person.isTest ?? false],
        )
      : [];
    const stage = !premises
      ? await initialStage(exec, null, actor?.person.isTest ?? false)
      : input.role === "tenant" && owners.length
        ? "owner"
        : await initialStage(
            exec,
            String(premises.building_id),
            actor?.person.isTest ?? false,
          );
    if (premises && actor && !adminSubmission && !input.registration_id) {
      const [duplicate] = await exec.query<Row>(
        `select 1 from registration where person_id=$1 and premises_id=$2 and is_test=$3
          and superseded_by is null and state in ('pending_review','need_clarification','disputed')
         union all
         select 1 from connection where person_id=$1 and premises_id=$2 and status='active'
         limit 1`,
        [actor.person.id, premises.id, actor.person.isTest],
      );
      if (duplicate) throw new ApiError("INVALID_TRANSITION", "Для помещения уже есть действующая связь или анкета на проверке");
    }
    if (input.registration_id) {
      const [existing] = await exec.query<Row>(
        "select * from registration where id=$1 and telegram_user_id=$2 for update",
        [text(input, "registration_id"), telegramId],
      );
      if (!existing || existing.is_test !== (actor?.person.isTest ?? false))
        throw new ApiError("NOT_FOUND");
      return reviseRegistration(deps, exec, actor, existing, input);
    }
    // Сериализация по Telegram закрывает гонку между диалогами и API. Индекс — второй заслон.
    if (!hasPremises) {
      let identity = telegramId;
      if (!identity && actor) {
        const [profile] = await exec.query<Row>("select telegram_user_id from profile where id=$1 and archived_at is null", [actor.profile.id]);
        identity = profile?.telegram_user_id ? String(profile.telegram_user_id) : undefined;
      }
      if (!identity) throw new ApiError("UNAUTHENTICATED");
      telegramId = identity;
      await exec.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`registration:${identity}`]);
      const existing = await exec.query<Row>(
        "select id from registration where telegram_user_id=$1 and premises_id is null and superseded_by is null and state<>'withdrawn' for update", [identity],
      );
      if (existing.length) throw new ApiError("INVALID_TRANSITION", "Анкета уже существует. Откройте её для исправления.");
      const profiles = await exec.query<Row>("select id from profile where telegram_user_id=$1 and archived_at is null", [identity]);
      if (profiles.length && !actor) throw new ApiError("INVALID_TRANSITION", "Аккаунт уже зарегистрирован");
      const [closed] = await exec.query<Row>(
        `select r.* from registration r where r.telegram_user_id=$1 and r.premises_id is null
          and r.superseded_by is null and r.state='withdrawn' and r.is_test=$2 order by r.created_at desc limit 1 for update`, [identity, actor?.person.isTest ?? false],
      );
      if (closed) {
        const [reopened] = await exec.query<Row>(
          "update registration set draft=$2::text::jsonb,state='pending_review',withdrawn_at=null,confirmed_draft=null,reactivating=(person_id is not null),review_stage=$3,decided_reason=null,stage_due_at=null,total_due_at=null,overdue_at=null where id=$1 returning *",
          [closed.id, JSON.stringify(draft), stage],
        );
        const due = await startTimer(exec, "registration_stage", String(closed.id), stage);
        await exec.query("update registration set stage_due_at=$2 where id=$1", [closed.id, due.toISOString()]);
        await notifyRegistrationReviewers(exec, closed, fullName, stage, null);
        return reopened!;
      }
      const [archived] = await exec.query<Row>(
        "select pr.person_id from profile pr join person n on n.id=pr.person_id where pr.telegram_user_id=$1 and pr.archived_at is not null and n.status='archived' and n.is_test=$2", [identity, actor?.person.isTest ?? false],
      );
      if (archived) { personId = String(archived.person_id); reactivating = true; }


    }
    const [row] = await exec.query<Row>(
      `insert into registration(person_id,draft,premises_id,role,source,telegram_user_id,review_stage,is_test,reactivating)
      values ($1,$2::text::jsonb,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [
        personId,
        JSON.stringify(draft),
        premises?.id ?? null,
        premises ? input.role : null,
        adminSubmission ? "admin" : "bot",
        telegramId ?? null,
        stage,
        actor?.person.isTest ?? false,
        reactivating,
      ],
    );
    const due = await startTimer(
      exec,
      stage === "owner" ? "tenant_wait" : "registration_stage",
      String(row!.id),
      stage,
    );
    await exec.query("update registration set stage_due_at=$2 where id=$1", [
      row!.id,
      due.toISOString(),
    ]);
    if (premises) {
      const premiseText = `${label(premiseLabels, premises.kind, "ru")} ${premises.number}`,
        premiseTextKk = `${label(premiseLabels, premises.kind, "kk")} ${premises.number}`;
      for (const owner of owners)
        if (stage === "owner")
          await notifyPerson(
            exec,
            String(owner.person_id),
            templateNotice("notices.registrations_service_submit_registration_1", {fullname: fullName, premisetext: premiseText, premisetextkk: premiseTextKk}),
            `${row!.id}:owner:${owner.person_id}`,
            { registrationAccess: { premisesId: String(premises.id), role: "owner" }, buildingIds: [String(premises.building_id)] },
          );
    }
    if (stage !== "owner")
      for (const reviewer of await reviewers(
        exec,
        premises ? String(premises.building_id) : null,
        stage,
        actor?.person.isTest ?? false,
      ))
        await notifyPerson(
          exec,
          reviewer,
          templateNotice("notices.registrations_service_submit_registration_2", {fullname: fullName, premisetext: premises ? `${label(premiseLabels, premises.kind, "ru")} ${premises.number}` : "", premisetextkk: premises ? `${label(premiseLabels, premises.kind, "kk")} ${premises.number}` : ""}),
          `${row!.id}:review:${reviewer}`,
          premises
            ? { bot: "worker", registrationAccess: { premisesId: String(premises.id), role: stage }, buildingIds: [String(premises.building_id)] }
            : { bot: "worker", buildingIds: [], registrationAccess: { premisesId: null, role: stage } },
        );
    if (actor)
      await recordAudit(
        deps,
        exec,
        actor,
        "registration.submit",
        "registration",
        String(row!.id),
        premises ? [String(premises.building_id)] : [],
        null,
        { state: "pending_review" },
      );
    return { ...row, stage_due_at: due.toISOString() };
  });
}
export async function editRegistration(
  deps: RegistryDeps, actor: Actor, id: string, input: Row,
): Promise<Row> {
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    const [row] = await exec.query<Row>("select * from registration where id=$1 and person_id=$2 for update", [id, actor.person.id]);
    if (!row || row.is_test !== actor.person.isTest) throw new ApiError("NOT_FOUND");
    return reviseRegistration(deps, exec, actor, row, { ...jsonValue<Row>(row.draft), ...input });
  });
}

export { activeOwner, bindResident, revokeOwnConnection } from "./connections.ts";

export { dedupeRegistrations, listRegistrations } from "./queries.ts";

export { reviewRegistration } from "./review.ts";

export { createInvite, acceptInvite, inviteNeedsRegistrationReview, acceptInviteForNewTelegram, revokeInvite } from "./invites.ts";

export { recoverTelegram } from "./recovery.ts";
