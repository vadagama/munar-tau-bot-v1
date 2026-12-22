import { lockAudience } from "../registry/audience-lock.ts";
import { templateNotice } from "../../templates/notice.ts";
import { notifyPerson } from "./notifications.ts";
import { buildingLabels, label, premiseLabels, roleLabels } from "../../locales/registry.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import { getPremises, recordAudit, type RegistryDeps } from "../registry/service.ts";
import { text, validateConnectionRole, type Row } from "../registry/validation.ts";

export async function activeOwner(
  exec: DbExecutor,
  actor: Actor,
  premisesId: string,
): Promise<void> {
  const rows = await exec.query(
    "select id from connection where person_id=$1 and premises_id=$2 and role='owner' and status='active' for update",
    [actor.person.id, premisesId],
  );
  if (!rows.length) throw new ApiError("NOT_FOUND");
}

/** ADR-020: собственник привязывает приглашённого жильца к своему помещению. */
export async function bindResident(
  deps: RegistryDeps,
  actor: Actor,
  input: Row,
): Promise<Row> {
  const personId = String(input.person_id ?? "");
  const role = String(input.role ?? "");
  if (!personId) throw new ApiError("VALIDATION_FAILED", "Укажите жильца");
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    if (personId === actor.person.id)
      throw new ApiError("NOT_FOUND", "Себя привязать нельзя");
    const premises = await getPremises(exec, text(input, "premises_id"));
    if (premises.is_test !== actor.person.isTest || premises.status !== "active")
      throw new ApiError("NOT_FOUND");
    await activeOwner(exec, actor, String(premises.id));
    validateConnectionRole(String(premises.kind), role);
    if (role === "owner")
      throw new ApiError("FORBIDDEN", "Привязка не выдаёт собственность");
    // Привязать можно только человека, зарегистрировавшегося по приглашению
    // этого собственника (ADR-020, границы доверия).
    const [invited] = await exec.query<Row>(
      `select n.id from person n
      where n.id=$1 and n.status='active' and n.is_test=$2
      and exists(
        select 1 from invite i join profile pr on pr.id=i.used_by_profile and pr.archived_at is null
        where i.created_by=$3 and i.source='owner' and i.status='used' and i.premises_id is null and pr.person_id=n.id) for update`,
      [personId, actor.person.isTest, actor.person.id],
    );
    if (!invited)
      throw new ApiError(
        "NOT_FOUND",
        "Жилец не найден среди ваших приглашённых",
      );
    const existing = await exec.query(
      "select id from connection where person_id=$1 and premises_id=$2 and status='active' for update",
      [personId, premises.id],
    );
    if (existing.length)
      throw new ApiError(
        "INVALID_TRANSITION",
        "У жильца уже есть действующая связь с этим помещением",
      );
    const [connection] = await exec.query<Row>(
      `insert into connection(person_id,premises_id,role,basis,status,confirmed_by,confirmed_at,created_by)
      values ($1,$2,$3,$4,'active',$5,now(),$5) returning *`,
      [
        personId,
        premises.id,
        role,
        role === "tenant" ? "rent" : "family",
        actor.person.id,
      ],
    );
    await notifyPerson(
      exec,
      personId,
      templateNotice("notices.registrations_service_bind_resident", {
        premise_ru: `${label(buildingLabels, "house", "ru")} ${premises.code ?? "—"}, ${
          label(premiseLabels, premises.kind, "ru")
        } ${premises.number}, ${label(roleLabels, role, "ru")}`,
        premise_kk: `${label(buildingLabels, "house", "kk")} ${premises.code ?? "—"}, ${
          label(premiseLabels, premises.kind, "kk")
        } ${premises.number}, ${label(roleLabels, role, "kk")}`,
      }),
      `${connection!.id}:bound`,
    );
    await recordAudit(
      deps,
      exec,
      actor,
      "connection.bind",
      "connection",
      String(connection!.id),
      [String(premises.building_id)],
      null,
      { person_id: personId, role },
    );
    return connection!;
  });
}
export async function revokeOwnConnection(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  reason: string,
): Promise<void> {
  if (!reason.trim())
    throw new ApiError("VALIDATION_FAILED", "Укажите причину");
  await deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const [row] = await exec.query<Row>(
      "select * from connection where id=$1 for update",
      [id],
    );
    if (!row) throw new ApiError("NOT_FOUND");
    await activeOwner(exec, actor, String(row.premises_id));
    if (
      row.role === "owner" ||
      row.confirmed_by !== actor.person.id ||
      row.status !== "active"
    )
      throw new ApiError(
        "FORBIDDEN",
        "Можно отозвать только свой подтверждённый доступ проживающего",
      );
    const premises = await getPremises(exec, String(row.premises_id));
    await exec.query(
      "update connection set status='revoked',revoked_reason=$2,end_date=current_date where id=$1",
      [id, reason],
    );
    await notifyPerson(
      exec,
      String(row.person_id),
      templateNotice("notices.registrations_service_revoke_own_connection_6", {reason: reason}),
      `${id}:revoked`,
    );
    await recordAudit(
      deps,
      exec,
      actor,
      "connection.revoke",
      "connection",
      id,
      [String(premises.building_id)],
      { status: "active" },
      { status: "revoked" },
      reason,
    );
  });
}
