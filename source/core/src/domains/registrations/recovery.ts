import { lockAudience } from "../registry/audience-lock.ts";
import { jsonValue, text, type Row } from "../registry/validation.ts";
import type { Actor } from "../../pdp/types.ts";
import { ApiError } from "../../errors/api.ts";
import { requireBuilding } from "../registry/access.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";

/** REG-10/AUTH-03: перенос только на Telegram из серверной анкеты после ручной проверки в кабинете. */
export async function recoverTelegram(
  deps: RegistryDeps,
  actor: Actor,
  personId: string,
  input: Row,
): Promise<Row> {
  const reason = text(input, "verified_basis"),
    registrationId = text(input, "registration_id");
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const [person] = await exec.query<Row>(
      "select * from person where id=$1 for update",
      [personId],
    );
    if (!person || person.is_test !== actor.person.isTest)
      throw new ApiError("NOT_FOUND");
    if (actor.emulation) throw new ApiError("FORBIDDEN");
    const previous = await exec.query<Row>(
      "select id,telegram_user_id from profile where person_id=$1 and archived_at is null for update",
      [personId],
    );
    if (!previous.length)
      throw new ApiError(
        "VALIDATION_FAILED",
        "Нет действующей привязки для восстановления",
      );
    const buildings = await exec.query<{ building_id: string }>(
      "select distinct p.building_id from connection c join premises p on p.id=c.premises_id where c.person_id=$1",
      [personId],
    );
    const roles = await exec.query<{ role: string }>(
      "select role from staff_assignment where person_id=$1 and status='active'",
      [personId],
    );
    const targetPrivileged = roles.some(
      (r) => r.role === "chairman" || r.role === "tech_admin",
    );
    const technical = actor.assignments.some((a) => a.role === "tech_admin");
    if (targetPrivileged) {
      if (!technical || actor.person.id === personId)
        throw new ApiError(
          "FORBIDDEN",
          "Восстановление привилегированного аккаунта выполняет другой технический администратор",
        );
    } else {
      if (
        !actor.assignments.some(
          (a) => a.role === "chairman" || a.role === "administrator",
        )
      )
        throw new ApiError("FORBIDDEN");
      if (
        !buildings.length &&
        !actor.assignments.some((a) => a.role === "chairman")
      )
        throw new ApiError("NOT_FOUND");
      for (const b of buildings) requireBuilding(actor, b.building_id);
    }
    const [registration] = await exec.query<Row>(
      "select * from registration where id=$1 and state in ('pending_review','need_clarification') and superseded_by is null and telegram_user_id is not null for update",
      [registrationId],
    );
    if (!registration || registration.is_test !== actor.person.isTest)
      throw new ApiError("NOT_FOUND");
    const linked = await exec.query(
      "select id from connection where person_id=$1 and premises_id=$2",
      [personId, registration.premises_id],
    );
    if (!linked.length)
      throw new ApiError(
        "VALIDATION_FAILED",
        "Анкета должна относиться к проверяемому помещению человека",
      );
    const taken = await exec.query(
      "select id from profile where telegram_user_id=$1 and archived_at is null",
      [registration.telegram_user_id],
    );
    if (taken.length)
      throw new ApiError(
        "VALIDATION_FAILED",
        "Новый Telegram уже привязан; требуется отдельная проверка",
      );
    await exec.query(
      "update access_session set revoked_at=now(),revoked_reason='Telegram recovery' where profile_id in (select id from profile where person_id=$1) and revoked_at is null",
      [personId],
    );
    await exec.query(
      "update notification set state='failed',last_error='PROFILE_RECOVERED' where telegram_user_id=any($1::bigint[]) and state='queued'",
      [previous.map((p) => String(p.telegram_user_id))],
    );
    await exec.query(
      "update emulation_session set state='ended',ended_at=now() where tech_admin_profile_id=any($1::uuid[]) and state='active'",
      [previous.map((p) => String(p.id))],
    );
    await exec.query(
      "update profile set archived_at=now() where person_id=$1 and archived_at is null",
      [personId],
    );
    const draft = jsonValue<Row>(registration.draft);
    const [profile] = await exec.query<Row>(
      "insert into profile(person_id,telegram_user_id,language,is_test,telegram_username) values ($1,$2,$3,$4,$5) returning id",
      [personId, registration.telegram_user_id, draft.language, person.is_test, registration.telegram_username ?? null],
    );
    await exec.query(
      "update registration set person_id=$2,state='approved',checker_id=$3,decided_at=now(),decided_reason=$4 where id=$1",
      [registrationId, personId, actor.person.id, reason],
    );
    await exec.query(
      "update timer set state='canceled' where entity_id=$1 and state='pending'",
      [registrationId],
    );
    await recordAudit(
      deps,
      exec,
      actor,
      "registry.telegram.recovery",
      "person",
      personId,
      buildings.map((b) => b.building_id),
      null,
      { profile_id: profile!.id, registration_id: registrationId },
      reason,
    );
    return { person_id: personId, profile_id: profile!.id };
  });
}
