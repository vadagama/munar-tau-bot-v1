import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { recipientActor } from "../notifications/service.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { idempotent } from "../requests/service.ts";
import { isGateStaffRole } from "./gate-access.ts";
import { parseGateId } from "./gate-input.ts";
import { requireApplicationSettings } from "./gate-settings.ts";
import { APPLICATION_KINDS, type ApplicationKind, type ApplicationVariant } from "./settings-catalog.ts";

export type ResidentVariant = Pick<ApplicationVariant, "id" | "name" | "kind" | "comment_mode" | "track_mode">;

export async function listResidentVariants(exec: DbExecutor, actor: Actor) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return exec.query<ResidentVariant>(
    "select id,name,kind,comment_mode,track_mode from access_application_variant where is_test=$1 and archived_at is null order by name,id",
    [actor.person.isTest],
  );
}

export async function loadVariant(exec: DbExecutor, actor: Actor, value: unknown, kind: ApplicationKind, lock = false) {
  if (value == null || value === "") return null;
  const id = parseGateId(value, "Выберите вид заявки");
  const [variant] = await exec.query<ApplicationVariant>(
    `select * from access_application_variant where id=$1 and is_test=$2 and kind=$3 and archived_at is null ${lock ? "for share" : ""}`,
    [id, actor.person.isTest, kind],
  );
  if (!variant) invalid("Этот вид заявки недоступен");
  return variant;
}

export async function filterVariantPremises<T extends { id: string }>(
  exec: DbExecutor, variant: ApplicationVariant | null, rows: T[],
) {
  if (!variant || (!variant.premises_ids.length && !variant.building_ids.length)) return rows;
  const allowed = await exec.query<{ id: string }>(
    "select id from premises where id=any($1::uuid[]) and (id=any($2::uuid[]) or building_id=any($3::uuid[]))",
    [rows.map(row => row.id), variant.premises_ids, variant.building_ids],
  );
  const ids = new Set(allowed.map(row => row.id));
  return rows.filter(row => ids.has(row.id));
}

export function validateVariantObjects(variant: ApplicationVariant, place: string, building: string, barrier?: string) {
  if ((variant.premises_ids.length || variant.building_ids.length) &&
      !variant.premises_ids.includes(place) && !variant.building_ids.includes(building)) {
    invalid("Это помещение недоступно для выбранного вида заявки");
  }
  if (variant.barrier_ids.length && (!barrier || !variant.barrier_ids.includes(barrier))) {
    invalid("Это ограждение недоступно для выбранного вида заявки");
  }
}

export function variantField(value: unknown, mode: ApplicationVariant["comment_mode"], label: string) {
  if (mode === "hidden") return null;
  if (value != null && (typeof value !== "string" || value.length > 1000)) invalid(`Проверьте поле «${label}»`);
  const cleaned = typeof value === "string" ? value.trim() : "";
  if (!cleaned && mode === "required") invalid(`Заполните поле «${label}»`);
  return cleaned || null;
}

function ids(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > 1000) invalid("Проверьте список объектов");
  return [...new Set(input.map(value => parseGateId(value, "Проверьте список объектов")))];
}
function fieldMode(value: unknown) {
  if (value !== "hidden" && value !== "optional" && value !== "required") invalid("Проверьте настройку полей формы");
  return value;
}
function minutes(value: unknown, min: number) {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > 1440) invalid("Проверьте время в минутах");
  return value;
}

export async function saveApplicationVariant(deps: RegistryDeps, actor: Actor, input: Row, key: unknown, id?: string) {
  requireApplicationSettings(actor);
  const kind = input.kind as ApplicationKind;
  if (typeof kind !== "string" || !Object.hasOwn(APPLICATION_KINDS, kind)) invalid("Выберите базовый сценарий");
  const name = text(input, "name");
  if (name.length > 120) invalid("Название должно быть не длиннее 120 символов");
  const personId = parseGateId(input.person_id, "Выберите дежурного");
  const reserveId = parseGateId(input.reserve_person_id, "Выберите резервного дежурного");
  if (personId === reserveId) invalid("Выберите двух разных сотрудников");
  const barrierIds = kind === "gate_opening" ? ids(input.barrier_ids) : [];
  const buildingIds = ids(input.building_ids);
  const premisesIds = ids(input.premises_ids);
  const commentMode = fieldMode(input.comment_mode);
  const trackMode = kind === "gate_opening" ? fieldMode(input.track_mode) : "hidden";
  const reaction = minutes(input.reaction_minutes, 1);
  const advance = kind === "gate_opening" && reaction != null ? minutes(input.advance_minutes, 0) : null;

  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.variant.save", key, { id, kind, name, personId, reserveId,
      barrierIds, buildingIds, premisesIds, commentMode, trackMode, reaction, advance }, async () => {
      const primary = await recipientActor(exec, personId);
      const reserve = await recipientActor(exec, reserveId);
      if (!primary || !reserve || primary.person.isTest !== reserve.person.isTest ||
          ![primary, reserve].every(item => item.assignments.some(a => isGateStaffRole(a.role)))) {
        invalid("Выберите двух действующих сотрудников из одной среды");
      }
      const isTest = primary.person.isTest;
      const [counts] = await exec.query<{ barriers: number; buildings: number; premises: number }>(
        `select (select count(*)::int from access_barrier where id=any($1::uuid[])) as barriers,
          (select count(*)::int from building where id=any($2::uuid[])) as buildings,
          (select count(*)::int from premises where id=any($3::uuid[]) and is_test=$4) as premises`,
        [barrierIds, buildingIds, premisesIds, isTest],
      );
      if (counts?.barriers !== barrierIds.length || counts.buildings !== buildingIds.length || counts.premises !== premisesIds.length) {
        invalid("Некоторые выбранные объекты недоступны в этой среде");
      }
      const values = [name, kind, isTest, personId, reserveId, barrierIds, buildingIds, premisesIds, commentMode, trackMode, reaction, advance];
      const [previous] = id ? await exec.query<ApplicationVariant>(
        "select * from access_application_variant where id=$1 and archived_at is null for update", [id],
      ) : [];
      const [saved] = id
        ? await exec.query<ApplicationVariant>(
          `update access_application_variant set name=$1,person_id=$4,reserve_person_id=$5,barrier_ids=$6,
            building_ids=$7,premises_ids=$8,comment_mode=$9,track_mode=$10,reaction_minutes=$11,advance_minutes=$12
            where id=$13 and kind=$2 and is_test=$3 and archived_at is null returning *`, [...values, id],
        )
        : await exec.query<ApplicationVariant>(
          `insert into access_application_variant(name,kind,is_test,person_id,reserve_person_id,barrier_ids,
            building_ids,premises_ids,comment_mode,track_mode,reaction_minutes,advance_minutes)
            values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, values,
        );
      if (!saved) invalid("Нельзя изменить базовый сценарий или среду сохранённого вида заявки");
      await recordAudit(deps, exec, actor, "access_application.variant.save", "access_application_variant",
        saved.id, buildingIds, previous ?? null, saved);
      return saved;
    });
  });
}

export async function archiveApplicationVariant(deps: RegistryDeps, actor: Actor, id: string) {
  requireApplicationSettings(actor);
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    const [variant] = await exec.query<ApplicationVariant & { archived_at: string | Date | null }>(
      "select * from access_application_variant where id=$1 for update", [id],
    );
    if (!variant) throw new ApiError("NOT_FOUND");
    if (variant.archived_at) return { id };

    const [archived] = await exec.query<{ archived_at: string | Date }>(
      "update access_application_variant set archived_at=clock_timestamp() where id=$1 returning archived_at", [id],
    );
    await recordAudit(deps, exec, actor, "access_application.variant.archive", "access_application_variant",
      id, variant.building_ids, { archived_at: null }, archived!);
    return { id };
  });
}
