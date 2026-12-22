import {
  CABINET_ARTWORKS,
  CABINET_THEMES,
  type CabinetAppearanceSettings,
} from "../../core/src/domains/cabinet/appearance.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import { buildAuditInput } from "../../core/src/domains/audit/entry.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import type { Route, RouteContext } from "./handlers.ts";

const selectSettings = "select theme, artwork, version from public.cabinet_appearance where singleton";

async function readAppearance(exec: DbExecutor, lock = false) {
  const [settings] = await exec.query<CabinetAppearanceSettings>(selectSettings + (lock ? " for update" : ""));
  if (!settings) throw new ApiError("INTERNAL", "Настройки оформления кабинета недоступны");
  return settings;
}

async function saveAppearance({ actor, body, deps }: RouteContext) {
  if (actor.person.isTest) throw new ApiError("FORBIDDEN");
  const theme = CABINET_THEMES.find(value => value === body.theme);
  const artwork = CABINET_ARTWORKS.find(value => value === body.artwork);
  const version = body.expected_version;
  if (!theme || !artwork || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new ApiError("VALIDATION_FAILED", "Укажите тему, иллюстрацию и версию настроек");
  }
  return await deps.db.transaction(async exec => {
    const before = await readAppearance(exec, true);
    if (version !== before.version) {
      throw new ApiError("CONCURRENT_MODIFICATION", "Оформление уже изменил другой сотрудник");
    }
    if (theme === before.theme && artwork === before.artwork) return before;
    const [after] = await exec.query<CabinetAppearanceSettings>(
      "update public.cabinet_appearance set theme=$1, artwork=$2, version=version+1 where singleton returning theme, artwork, version",
      [theme, artwork],
    );
    if (!after) throw new ApiError("INTERNAL");
    await deps.audit.append(exec, buildAuditInput(actor, {
      action: "settings.cabinet_appearance.edit",
      entityType: "cabinet_appearance",
      entityId: null,
      buildingIds: [],
      before,
      after,
    }));
    return after;
  });
}

export const CABINET_APPEARANCE_ROUTES: Route[] = [
  { method: "GET", path: "/v1/meta/cabinet-appearance", action: "settings.cabinet_appearance.read", evaluateAs: "real",
    handler: async ({ deps }) => ({ body: await readAppearance(deps.db) }) },
  { method: "PUT", path: "/v1/settings/cabinet-appearance", action: "settings.cabinet_appearance.edit", evaluateAs: "effective",
    handler: async ctx => ({ body: await saveAppearance(ctx) }) },
];
