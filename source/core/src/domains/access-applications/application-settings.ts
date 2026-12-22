import { sortAddressRows } from "../../locales/registry.ts";
import type { Actor } from "../../pdp/types.ts";
import { recipientActor } from "../notifications/recipient.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { isGateStaffRole } from "./gate-access.ts";
import { parseGateId } from "./gate-input.ts";
import { listGateStaff, requireApplicationSettings } from "./gate-settings.ts";
import { APPLICATION_KINDS, type ApplicationKind } from "./settings-catalog.ts";

export async function listApplicationSettings(deps: RegistryDeps, actor: Actor) {
  requireApplicationSettings(actor);
  const assignments = await deps.db.query(
    "select kind,is_test,person_id,reserve_person_id from access_application_assignment order by kind,is_test",
  );
  const [staff, variants, barriers, buildings, premises, kinds] = await Promise.all([
    listGateStaff(deps.db),
    deps.db.query("select * from access_application_variant where archived_at is null order by name,id"),
    deps.db.query("select id,name,kind from access_barrier order by name,id"),
    deps.db.query("select id,name from building_with_address order by name,id"),
    deps.db.query(`select p.id,p.is_test,concat(b.name, ', ',p.number) as name from premises p
      join building_with_address b on b.id=p.building_id where p.status='active' and p.kind='parking_slot' order by b.name,p.number,p.id`),
    deps.db.query("select kind,name,reaction_seconds from access_application_kind_settings order by kind"),
  ]);
  return {
    assignments, staff, variants, kinds,
    barriers: sortAddressRows(barriers, "name"),
    buildings: sortAddressRows(buildings, "name"),
    premises: sortAddressRows(premises, "name"),
  };
}

export async function configureApplicationAssignment(deps: RegistryDeps, actor: Actor, input: Row) {
  requireApplicationSettings(actor);
  const kind = input.kind as ApplicationKind;
  if (typeof kind !== "string" || !Object.hasOwn(APPLICATION_KINDS, kind)) invalid("Выберите вид заявки");
  const name = input.name === undefined ? undefined : text(input, "name");
  if (name && name.length > 120) invalid("Название должно быть не длиннее 120 символов");
  const seconds = input.reaction_seconds;
  if (seconds !== undefined && seconds !== null &&
      (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1 || seconds > 604800)) {
    invalid("Укажите срок реакции от 1 секунды до 7 суток");
  }
  const personId = parseGateId(input.person_id, "Выберите дежурного");
  const legacy = kind !== "gate_opening" && typeof input.is_test === "boolean" && input.reserve_person_id === undefined;
  const reserveId = legacy || kind === "cleaning" && input.reserve_person_id == null
    ? null : parseGateId(input.reserve_person_id, "Выберите резервного дежурного");
  if (kind === "cleaning" && seconds != null && !reserveId) invalid("Для срока реакции выберите резервного дежурного");
  if (personId === reserveId) invalid("Выберите двух разных сотрудников");

  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    const primary = await recipientActor(exec, personId);
    if (!primary || !primary.assignments.some(a => isGateStaffRole(a.role))) invalid("Выберите действующего дежурного");
    const isTest = primary.person.isTest;
    if (input.is_test !== undefined && input.is_test !== isTest) invalid("Проверьте режим дежурного");
    if (reserveId) {
      const reserve = await recipientActor(exec, reserveId);
      if (!reserve || reserve.person.isTest !== isTest || !reserve.assignments.some(a => isGateStaffRole(a.role))) {
        invalid("Выберите действующего резервного дежурного из той же среды");
      }
    }
    const [previous] = await exec.query<{ person_id: string; reserve_person_id: string | null }>(
      "select person_id,reserve_person_id from access_application_assignment where kind=$1 and is_test=$2 for update",
      [kind, isTest],
    );
    const previousReserve = previous?.reserve_person_id;
    if (kind === "cleaning" && seconds === undefined && !reserveId) {
      const [settings] = await exec.query<{ reaction_seconds: number | null }>(
        "select reaction_seconds from access_application_kind_settings where kind=$1", [kind],
      );
      if (settings?.reaction_seconds != null) invalid("Для срока реакции выберите резервного дежурного");
    }
    const chosenReserve = kind === "cleaning" ? reserveId
      : reserveId ?? (previousReserve === personId ? null : previousReserve ?? null);
    await exec.query(
      `insert into access_application_assignment(kind,is_test,person_id,reserve_person_id) values($1,$2,$3,$4)
       on conflict(kind,is_test) do update set person_id=excluded.person_id,reserve_person_id=excluded.reserve_person_id`,
      [kind, isTest, personId, chosenReserve],
    );
    if (name !== undefined || seconds !== undefined) {
      await exec.query(
        `insert into access_application_kind_settings(kind,name,reaction_seconds) values($1,$2,$3)
         on conflict(kind) do update set
           name=case when $4 then excluded.name else access_application_kind_settings.name end,
           reaction_seconds=case when $5 then excluded.reaction_seconds else access_application_kind_settings.reaction_seconds end`,
        [kind, name ?? null, seconds ?? null, name !== undefined, seconds !== undefined],
      );
    }
    const result = { kind, is_test: isTest, person_id: personId, reserve_person_id: chosenReserve, ...(name === undefined ? {} : { name }),
      ...(seconds === undefined ? {} : { reaction_seconds: seconds }) };
    await recordAudit(deps, exec, actor, "access_application.assignment.configure", "access_application_assignment",
      null, [], previous ?? null, result);
    return result;
  });
}
