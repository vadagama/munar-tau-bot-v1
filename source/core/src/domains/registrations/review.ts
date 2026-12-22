import { lockAudience } from "../registry/audience-lock.ts";
import { templateNotice } from "../../templates/notice.ts";
import { notifyPerson, notifyTelegram } from "./notifications.ts";
import { label, stateLabels } from "../../locales/registry.ts";
import { jsonValue, text, type Row } from "../registry/validation.ts";
import { initialStage } from "./routing.ts";
import type { Actor } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import { requireBuilding } from "../registry/access.ts";
import { getPremises, recordAudit, type RegistryDeps } from "../registry/service.ts";
import { startTimer } from "../registry/time.ts";
import { activeOwner } from "./connections.ts";

export async function reviewRegistration(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  decision: "approve" | "reject" | "clarify" | "dispute",
  input: Row,
  asOwner = false,
): Promise<Row> {
  // approve не требует основания (диалог кабинета без полей); остальные решения валидирует text().
  const reason =
    decision === "approve" &&
    (input.reason === undefined ||
      input.reason === null ||
      String(input.reason).trim() === "")
      ? null
      : text(input, "reason");
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const [row] = await exec.query<Row>(
      "select * from registration where id=$1 for update",
      [id],
    );
    if (!row || row.superseded_by || row.is_test !== actor.person.isTest)
      throw new ApiError("NOT_FOUND");
    if (input.expected_version !== undefined && row.version !== input.expected_version)
      throw new ApiError("CONCURRENT_MODIFICATION");
    const correction = !!row.confirmed_draft;
    if ((correction || row.reactivating) && input.person_id && input.person_id !== row.person_id)
      throw new ApiError("FORBIDDEN", "Исправление не переносит анкету другому человеку");
    // Анкета-минимум (REG-01) хранится без premises_id: проверка помещения и
    // домовая область применяются только к привязанным анкетам.
    const premises = row.premises_id
      ? await getPremises(exec, String(row.premises_id))
      : null;
    if (premises && premises.is_test !== actor.person.isTest)
      throw new ApiError("NOT_FOUND");
    if (asOwner) {
      if (!premises)
        throw new ApiError(
          "INVALID_TRANSITION",
          "Подтверждение собственника доступно только для анкеты с помещением",
        );
      await activeOwner(exec, actor, String(premises.id));
      if (
        decision !== "dispute" &&
        (row.role !== "tenant" || row.review_stage !== "owner")
      )
        throw new ApiError("FORBIDDEN");
    } else {
      if (!can(actor, "registration.review").allow) throw new ApiError("FORBIDDEN");
      if (premises && !actor.assignments.some(a => a.role === "tech_admin")) requireBuilding(actor, String(premises.building_id));
      if (row.total_due_at && row.dispute_checker_id === actor.person.id)
        throw new ApiError(
          "FORBIDDEN",
          "Спор о собственных действиях передаётся председателю (CMP-02)",
        );
      const chairman = actor.assignments.some((a) => ["chairman", "tech_admin"].includes(a.role));
      if (decision !== "dispute") {
        if (row.review_stage === "owner")
          throw new ApiError(
            "FORBIDDEN",
            "Анкета ожидает решения собственника (48 часов)",
          );
        if (
          !chairman &&
          !actor.assignments.some((a) => a.role === row.review_stage)
        )
          throw new ApiError(
            "FORBIDDEN",
            "Анкета передана другому уровню рассмотрения",
          );
      }
    }
    if (decision === "dispute") {
      if (!premises)
        throw new ApiError(
          "INVALID_TRANSITION",
          "Спор оформляется о доступе к помещению — анкета без помещения не оспаривается",
        );
      if (row.role === "owner")
        throw new ApiError(
          "FORBIDDEN",
          "Собственники не оспаривают статус друг друга через доступ проживающего",
        );
      const [connection] = await exec.query<Row>(
        "select id from connection where id=$1 and status='active' for update",
        [row.connection_id],
      );
      if (!connection)
        throw new ApiError(
          "INVALID_TRANSITION",
          "Первоначальная связь уже прекращена",
        );
      if (row.state !== "approved")
        throw new ApiError(
          "INVALID_TRANSITION",
          "Оспаривается подтверждённый доступ",
        );
      const stage =
        !asOwner && row.checker_id === actor.person.id
          ? "chairman"
          : await initialStage(
              exec,
              String(premises.building_id),
              actor?.person.isTest ?? false,
            );
      const due = await startTimer(
        exec,
        "registration_stage",
        id,
        `dispute:${stage}`,
      );
      const total = await startTimer(
        exec,
        "dispute_total",
        id,
        "dispute:total",
      );
      await exec.query(
        "update registration set state='disputed',review_stage=$2,stage_due_at=$3,total_due_at=$4,decided_reason=$5,dispute_checker_id=checker_id where id=$1",
        [id, stage, due.toISOString(), total.toISOString(), reason],
      );
      await recordAudit(
        deps,
        exec,
        actor,
        "registration.dispute",
        "registration",
        id,
        [String(premises.building_id)],
        { state: row.state },
        { state: "disputed" },
        reason ?? undefined,
      );
      // Возражение не отзывает доступ (REG-05).
      return { ...row, state: "disputed" };
    }
    if (
      !["pending_review", "need_clarification", "disputed"].includes(
        String(row.state),
      )
    )
      throw new ApiError("INVALID_TRANSITION");
    let personId = row.person_id;
    if (decision === "approve") {
      const draft = jsonValue<Row>(row.draft);
      if (personId) {
        const [person] = await exec.query<Row>(
          "select id,is_test,status from person where id=$1 for update",
          [personId],
        );
        if (
          !person ||
          person.is_test !== actor.person.isTest ||
          (person.status !== "active" && !row.reactivating)
        )
          throw new ApiError("NOT_FOUND");
      }
      if (input.person_id) {
        if (asOwner)
          throw new ApiError(
            "FORBIDDEN",
            "Связывание с реестром выполняет администратор",
          );
        const [matched] = await exec.query<Row>(
          "select * from person where id=$1 for update",
          [text(input, "person_id")],
        );
        if (!matched || matched.is_test !== actor.person.isTest)
          throw new ApiError("NOT_FOUND");
        // Явно выбранная карточка проверяется по связи с этим помещением;
        // для анкеты без помещения достаточно существования карточки.
        if (premises) {
          const links = await exec.query(
            "select id from connection where person_id=$1 and premises_id=$2 and status<>'revoked'",
            [matched.id, premises.id],
          );
          if (!links.length)
            throw new ApiError(
              "VALIDATION_FAILED",
              "Карточка не связана с помещением; сначала проверьте реестр",
            );
        }
        personId = matched.id;
      }
      if (!personId) {
        try {
          const [person] = await exec.query<Row>(
            "insert into person(full_name,phone_e164,is_test) values ($1,$2,$3) returning id",
            [draft.full_name, draft.phone_e164, actor.person.isTest],
          );
          personId = person!.id;
        } catch (error) {
          if ((error as { code?: string }).code === "23505")
            throw new ApiError(
              "VALIDATION_FAILED",
              "В реестре уже есть карточка с этим телефоном — обновите страницу и привяжите её",
            );
          throw error;
        }
      }
      if (row.telegram_user_id) {
        const existing = await exec.query<Row>(
          "select * from profile where (person_id=$1 or telegram_user_id=$2) and (archived_at is null or ($3 and telegram_user_id=$2)) for update",
          [personId, row.telegram_user_id, row.reactivating === true],
        );
        if (
          existing.some(
            (p) =>
              p.person_id !== personId ||
              String(p.telegram_user_id) !== String(row.telegram_user_id),
          )
        )
          throw new ApiError(
            "VALIDATION_FAILED",
            "Перенос Telegram выполняется отдельной процедурой восстановления",
          );
        if (!existing.length)
          await exec.query(
            "insert into profile(person_id,telegram_user_id,language,is_test,telegram_username) values ($1,$2,$3,$4,$5)",
            [
              personId,
              row.telegram_user_id,
              draft.language,
              actor.person.isTest,
              row.telegram_username ?? null,
            ],
          );
      }
      if (correction || row.reactivating) {
        await exec.query("update person set full_name=$2,phone_e164=$3,status='active',updated_at=now() where id=$1", [personId, draft.full_name, draft.phone_e164]);
        await exec.query("update profile set language=$2,archived_at=null where person_id=$1 and telegram_user_id=$3", [personId, draft.language, row.telegram_user_id]);
      }
      if (premises && !correction && !row.reactivating) {
        const [active] = await exec.query<Row>(
          "select role from connection where person_id=$1 and premises_id=$2 and status='active'",
          [personId, premises.id],
        );
        if (active && active.role !== row.role)
          throw new ApiError(
            "VALIDATION_FAILED",
            "Изменение роли оформляется отдельно через реестр",
          );
        await exec.query(
          "update connection set status='active',confirmed_by=$3,confirmed_at=now() where person_id=$1 and premises_id=$2 and status='pending' and role=$4",
          [personId, premises.id, actor.person.id, row.role],
        );
        await exec.query(
          `insert into connection(person_id,premises_id,role,basis,status,confirmed_by,confirmed_at,created_by)
          select $1,$2,$3,$4,'active',$5,now(),$5 where not exists(select 1 from connection where person_id=$1 and premises_id=$2 and status='active')`,
          [
            personId,
            premises.id,
            row.role,
            row.role === "owner"
              ? "ownership"
              : row.role === "tenant"
                ? "rent"
                : "family",
            actor.person.id,
          ],
        );
      }
    }
    if (decision === "approve" && premises && !correction && !row.reactivating)
      await exec.query(
        "update registration set connection_id=(select id from connection where person_id=$2 and premises_id=$3 and status='active') where id=$1",
        [id, personId, premises.id],
      );
    if (decision === "reject" && row.total_due_at)
      await exec.query(
        "update connection set status='revoked',revoked_reason=$2,end_date=current_date where id=$1 and status='active' and role<>'owner'",
        [row.connection_id, reason],
      );
    const state =
      decision === "approve" || (correction && decision === "reject")
        ? "approved"
        : decision === "reject"
          ? "rejected"
          : "need_clarification";
    await exec.query(
      "update registration set state=$2,person_id=$3,checker_id=$4,decided_at=now(),decided_reason=$5,updated_at=now() where id=$1",
      [id, state, personId, actor.person.id, reason],
    );
    if (decision !== "clarify") await exec.query(
      "update registration set total_due_at=null,stage_due_at=null,dispute_checker_id=null,reactivating=case when $2 then false else reactivating end where id=$1", [id, decision === "approve"],
    );
    if (correction && decision !== "clarify") await exec.query(
      "update registration set draft=case when $2 then confirmed_draft else draft end,confirmed_draft=null where id=$1",
      [id, decision === "reject"],
    );
    if (decision !== "clarify")
      await exec.query(
        "update timer set state='canceled' where entity_id=$1 and state='pending'",
        [id],
      );
    const noticeKey = `${id}:${state}:${row.updated_at}`;
    if (decision === "approve" && !row.premises_id && !correction && typeof personId === "string") {
      await notifyPerson(exec, personId, templateNotice("notices.registration.access_approved"), noticeKey, {
        audience: "personal",
        miniAppAddPremises: true,
      });
    } else {
      await notifyTelegram(
        exec,
        row.telegram_user_id,
        correction ? templateNotice(`notices.registration.correction_${decision}`, { reason: "" })
          : templateNotice(decision === "clarify" ? "notices.registrations_service_review_registration_3_clarify" : "notices.registrations_service_review_registration_3", {state_ru:label(stateLabels,state,"ru"),state_kk:label(stateLabels,state,"kk"),reason:""}),
        noticeKey,
        "resident",
        deps.templates,
        correction ? undefined : {
          templateButton: {
            id: "open",
            command: decision === "clarify" ? "/fix" : "/status",
            miniAppProfileButtonId: decision === "clarify" ? undefined : "open_app",
          },
        },
      );
    }
    await recordAudit(
      deps,
      exec,
      actor,
      `registration.${decision}`,
      "registration",
      id,
      premises ? [String(premises.building_id)] : [],
      { state: row.state },
      { state, person_id: personId },
      reason ?? undefined,
    );
    return { ...row, state, person_id: personId };
  });
}
