import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid } from "../registry/validation.ts";
import { parseGateId } from "./gate-input.ts";
import { requireApplicationSettings } from "./gate-settings.ts";
import type { ApplicationKind, ApplicationVariant } from "./settings-catalog.ts";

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
