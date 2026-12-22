import type { DbClient, DbExecutor } from "../../db/client.ts";
import { formatPremisesAddress } from "../../locales/registry.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { requireGateCard, type GateCard } from "../access-applications/gate-queries.ts";
import { APPLICATION_KINDS, type ApplicationKind } from "../access-applications/settings-catalog.ts";
import { requireRequest, type RequestRow } from "../requests/access.ts";
import { idempotent } from "../../db/idempotency.ts";
import { jsonValue } from "../registry/validation.ts";
import type { ApplicationTemplate, FavoriteItem, FavoritePage, FavoriteTemplate, FavoriteType, RequestTemplate } from "./model.ts";

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sourceScope = "profile_id=$1 and is_test=$2 and source_type=$3";
const rowScope = sourceScope + " and source_id=$4";

interface FavoriteRow {
  source_id: string;
  created_at: string;
  snapshot_version: number;
  snapshot: FavoriteTemplate;
}

function scope(actor: Actor, type: FavoriteType) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return [actor.profile.id, actor.person.isTest, type] as const;
}

export function favoriteId(value: string): string {
  if (!idPattern.test(value)) throw new ApiError("VALIDATION_FAILED");
  return value.toLowerCase();
}

async function readOwnSource(exec: DbExecutor, actor: Actor, type: FavoriteType, id: string) {
  const resident = { ...actor, assignments: [] };
  const row = type === "request" ? await requireRequest(exec, resident, id) : await requireGateCard(exec, resident, id);
  if (row.author_person_id !== actor.person.id || row.state === "draft") throw new ApiError("NOT_FOUND");
  return row;
}

export function requestTemplate(row: RequestRow): RequestTemplate {
  return {
    type: "request", kind: row.kind,
    description: typeof row.description === "string" ? row.description : "",
    location_text: typeof row.location_text === "string" ? row.location_text : "",
    premises_id: row.premises_id, building_id: row.building_id,
  };
}

export function applicationTemplate(row: GateCard): ApplicationTemplate {
  if (!Object.hasOwn(APPLICATION_KINDS, row.kind)) throw new ApiError("VALIDATION_FAILED");
  const kind = row.kind as ApplicationKind;
  return {
    type: "application", kind, variant_id: row.variant_id ?? null, variant_name: row.variant_name ?? null,
    barrier_id: row.barrier_id, premises_id: row.premises_id, target_building_id: row.target_building_id ?? null,
    entrance: row.entrance, recipient_person_id: row.recipient_person_id, plate_number: row.plate_number,
    arrival_mode: row.arrival_mode, expected_arrival_at: row.expected_arrival_at ? new Date(row.expected_arrival_at).toISOString() : null,
    applicant_comment: row.applicant_comment ?? null,
  };
}

export function templateWithCurrentTime(template: FavoriteTemplate, now = Date.now()): FavoriteTemplate {
  if (template.type === "application" && template.arrival_mode === "scheduled" &&
      template.expected_arrival_at && !(Date.parse(template.expected_arrival_at) > now)) {
    return { ...template, expected_arrival_at: null };
  }
  return template;
}

function snapshot(row: FavoriteRow, type: FavoriteType) {
  const value = jsonValue<FavoriteTemplate>(row.snapshot);
  if (row.snapshot_version !== 1 || value?.type !== type || typeof value.kind !== "string") {
    throw new ApiError("INVALID_TRANSITION", "Этот шаблон нужно сохранить заново");
  }
  return value;
}

export async function changeFavorite(db: DbClient, actor: Actor, type: FavoriteType, id: string, favorited: boolean, key: string | null) {
  const params = [...scope(actor, type), id];
  return await db.transaction(async exec => {
    await idempotent(exec, actor,
      `resident-favorite:${actor.profile.id}:${actor.person.isTest}:${type}`, key, { id, favorited }, async () => {
        if (favorited) {
          const row = await readOwnSource(exec, actor, type, id);
          const saved = type === "request" ? requestTemplate(row as RequestRow) : applicationTemplate(row as GateCard);
          await exec.query(
            `insert into resident_favorite(profile_id,is_test,source_type,source_id,snapshot)
             values ($1,$2,$3,$4,$5::text::jsonb) on conflict do nothing`,
            [...params, JSON.stringify(saved)],
          );
        } else {
          await exec.query(`delete from resident_favorite where ${rowScope}`, params);
        }
        return { favorited };
      }, favorited ? () => readOwnSource(exec, actor, type, id) : undefined);
    const [row] = await exec.query(`select 1 from resident_favorite where ${rowScope}`, params);
    return { favorited: Boolean(row) };
  });
}

export async function getFavorite(db: DbExecutor, actor: Actor, type: FavoriteType, id: string, form: boolean) {
  const params = [...scope(actor, type), id];
  if (!form) {
    await readOwnSource(db, actor, type, id);
    const [row] = await db.query(`select 1 from resident_favorite where ${rowScope}`, params);
    return { favorited: Boolean(row) };
  }
  const [row] = await db.query<FavoriteRow>(`select snapshot,snapshot_version from resident_favorite where ${rowScope}`, params);
  if (!row) throw new ApiError("NOT_FOUND");
  await readOwnSource(db, actor, type, id);
  return { favorited: true, template: templateWithCurrentTime(snapshot(row, type)) };
}

function parseCursor(cursor: string | null): [string | null, string | null] {
  if (!cursor) return [null, null];
  try {
    if (cursor.length > 160) throw new Error();
    const [date, id, extra] = atob(cursor).split("|");
    if (!date || !Number.isFinite(Date.parse(date)) || !id || extra !== undefined) throw new Error();
    return [date, favoriteId(id)];
  } catch {
    throw new ApiError("VALIDATION_FAILED");
  }
}

async function applicationObjectName(exec: DbExecutor, source: GateCard, actor: Actor) {
  const name = source.barrier_name ?? source.target_building_name;
  if (name || !source.premises_id) return name ?? null;
  const [premises] = await exec.query<{ building_name: string; kind: string; number: string }>(
    `select coalesce(nullif(b.name,''),b.code) as building_name,p.kind,p.number
       from premises p join building_with_address b on b.id=p.building_id
      where p.id=$1 and p.is_test=$2`,
    [source.premises_id, actor.person.isTest],
  );
  return premises ? formatPremisesAddress(premises.building_name, premises.kind, premises.number, actor.profile.language) : null;
}

export async function listFavorites(db: DbExecutor, actor: Actor, type: FavoriteType, cursor: string | null): Promise<FavoritePage> {
  const size = 12;
  const rows = await db.query<FavoriteRow>(
    `select source_id,created_at::text,snapshot_version,snapshot from resident_favorite
     where ${sourceScope} and ($4::timestamptz is null or (created_at,source_id) < ($4::timestamptz,$5::uuid))
     order by created_at desc,source_id desc limit $6`,
    [...scope(actor, type), ...parseCursor(cursor), size + 1],
  );
  const items = await Promise.all(rows.slice(0, size).map(async (row): Promise<FavoriteItem> => {
    try {
      const source = await readOwnSource(db, actor, type, row.source_id);
      const saved = snapshot(row, type);
      return {
        source_id: row.source_id, kind: saved.kind,
        title: saved.type === "request" ? saved.description.slice(0, 180) : saved.variant_name,
        object_name: saved.type === "application" ? await applicationObjectName(db, source as GateCard, actor) : null,
        detail: saved.type === "request" ? saved.location_text : saved.plate_number,
      };
    } catch (error) {
      if (!(error instanceof ApiError) || !["NOT_FOUND", "INVALID_TRANSITION"].includes(error.code)) throw error;
      return { source_id: row.source_id, kind: null, title: null, object_name: null, detail: null };
    }
  }));
  const last = rows[size - 1];
  return { items, next_cursor: rows.length > size && last ? btoa(`${last.created_at}|${last.source_id}`) : null };
}
