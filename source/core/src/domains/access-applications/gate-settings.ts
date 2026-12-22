import { sortAddressRows } from "../../locales/registry.ts";
import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor } from "../../pdp/types.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { barrierCoordinates, parseBarrierCoordinates } from "./barrier-coordinates.ts";
import { parseGateId } from "./gate-input.ts";
import { BARRIER_KINDS, barrierNeedsBuilding, type ApplicationVariant, type BarrierKind } from "./settings-catalog.ts";

interface Barrier {
  id: string;
  name: string;
  location: string;
  kind: BarrierKind;
  active: boolean;
  building_id: string | null;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
}

const barrierColumns = "id,name,location,kind,active,building_id,latitude,longitude,description";

export function requireApplicationSettings(actor: Actor) {
  if (!can(actor, "access_application.configure").allow || actor.person.status !== "active") {
    throw new ApiError("FORBIDDEN");
  }
}

export async function listAvailableBarriers(exec: DbExecutor, actor: Actor, variant?: Pick<ApplicationVariant, "barrier_ids"> | null) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return exec.query<Pick<Barrier, "id" | "name" | "location">>(
    `select b.id,b.name,b.location from access_barrier b where b.active and
       (case when cardinality($1::uuid[])>0 then b.id=any($1::uuid[]) else b.kind='barrier' end)
       order by b.name,b.id`,
    [variant?.barrier_ids ?? []],
  ).then(rows => sortAddressRows(rows, "name"));
}

export async function listGateSettings(deps: RegistryDeps, actor: Actor) {
  requireApplicationSettings(actor);
  const [barriers, buildings] = await Promise.all([
    deps.db.query<Barrier>(`select ${barrierColumns} from access_barrier order by name,id`),
    deps.db.query<{ id: string; name: string }>("select id,coalesce(nullif(trim(name),''),code) as name from building_with_address order by name,id"),
  ]);
  return {
    barriers: sortAddressRows(barriers, "name"),
    buildings: sortAddressRows(buildings, "name"),
    supports_coordinates: true,
    supports_description: true,
    supports_editing: true,
  };
}

export async function listGateStaff(exec: DbExecutor) {
  return exec.query<{ id: string; full_name: string; is_test: boolean }>(
    `select n.id,n.full_name,n.is_test from person n where n.status='active'
      and exists(select 1 from profile p where p.person_id=n.id and p.archived_at is null and p.is_test=n.is_test)
      and exists(select 1 from staff_assignment a where a.person_id=n.id and a.status='active'
        and a.role in ('root_admin','chairman','administrator','deputy','duty','executor')
        and (a.valid_from is null or a.valid_from <= now())
        and (a.valid_until is null or a.valid_until > now()))
      order by n.full_name,n.id`,
  );
}

function barrierDetails(input: Row, kind: unknown) {
  if (typeof kind !== "string" || !Object.hasOwn(BARRIER_KINDS, kind)) invalid("Выберите тип ограждения");
  const buildingId = barrierNeedsBuilding(kind) ? parseGateId(input.building_id, "Выберите здание") : null;
  const coordinates = barrierCoordinates(input.latitude, input.longitude);
  if ((input.latitude != null || input.longitude != null) && !coordinates) {
    invalid("Укажите широту от −90 до 90 и долготу от −180 до 180");
  }
  if (input.description != null && (typeof input.description !== "string" || input.description.length > 1000)) {
    invalid("Описание должно содержать не более 1000 символов");
  }
  return {
    name: text(input, "name"),
    kind,
    building_id: buildingId,
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    description: (typeof input.description === "string" && input.description.trim()) || null,
  };
}

async function requireBarrierBuilding(exec: DbExecutor, id: string | null) {
  if (!id) return;
  const [building] = await exec.query("select id from building_with_address where id=$1 for key share", [id]);
  if (!building) invalid("Выберите существующее здание");
}

export async function createGateBarrier(deps: RegistryDeps, actor: Actor, input: Row, key: unknown) {
  requireApplicationSettings(actor);
  const details = barrierDetails(input, input.kind === undefined ? "barrier" : input.kind);
  const { name, kind, building_id, latitude, longitude, description } = details;
  const fields = {
    ...(building_id ? { building_id } : {}),
    name,
    location: input.location === undefined || input.location === "" ? "" : text(input, "location"),
    ...(input.kind === undefined ? {} : { kind }),
    ...(latitude !== null ? { latitude, longitude } : {}),
    ...(description ? { description } : {}),
  };
  return deps.db.transaction(exec => idempotent(exec, actor, "access-application.barrier.create", key, fields, async () => {
    await requireBarrierBuilding(exec, building_id);
    const [barrier] = await exec.query<Barrier>(
      `insert into access_barrier(name,location,kind,building_id,latitude,longitude,description)
       values($1,$2,$3,$4,$5,$6,$7) returning ${barrierColumns}`,
      [name, fields.location, kind, building_id, latitude, longitude, description],
    );
    await recordAudit(deps, exec, actor, "access_application.barrier.create", "access_barrier",
      barrier!.id, building_id ? [building_id] : [], null, fields);
    return barrier!;
  }));
}

export async function updateGateBarrierDetails(deps: RegistryDeps, actor: Actor, id: string, input: Row) {
  requireApplicationSettings(actor);
  const details = barrierDetails(input, input.kind);
  return deps.db.transaction(async exec => {
    const [before] = await exec.query<Barrier>(
      `select ${barrierColumns} from access_barrier where id=$1 for update`, [id],
    );
    if (!before) throw new ApiError("NOT_FOUND");
    const { name, kind, building_id, latitude, longitude, description } = details;
    const location = parseBarrierCoordinates(before.location)
      ? (latitude === null ? "" : `${latitude}, ${longitude}`)
      : before.location;
    const changes = { ...details, location };
    if ((Object.keys(changes) as (keyof typeof changes)[]).every(key => before[key] === changes[key])) return before;
    await requireBarrierBuilding(exec, building_id);
    const [after] = await exec.query<Barrier>(
      `update access_barrier set name=$2,kind=$3,building_id=$4,latitude=$5,longitude=$6,description=$7,location=$8
       where id=$1 returning ${barrierColumns}`,
      [id, name, kind, building_id, latitude, longitude, description, location],
    );
    const buildings = [...new Set([before.building_id, building_id].filter((value): value is string => value !== null))];
    await recordAudit(deps, exec, actor, "access_application.barrier.update", "access_barrier", id, buildings, before, after!);
    return after!;
  });
}

export async function setGateBarrierActive(deps: RegistryDeps, actor: Actor, id: string, active: unknown) {
  requireApplicationSettings(actor);
  if (typeof active !== "boolean") invalid("Укажите доступность ограждения");
  return deps.db.transaction(async exec => {
    const [barrier] = await exec.query<Barrier>(
      `select ${barrierColumns} from access_barrier where id=$1 for update`, [id],
    );
    if (!barrier) throw new ApiError("NOT_FOUND");
    if (barrier.active === active) return barrier;
    await exec.query("update access_barrier set active=$2 where id=$1", [id, active]);
    await recordAudit(deps, exec, actor, "access_application.barrier.activation", "access_barrier",
      id, [], { active: barrier.active }, { active });
    return { ...barrier, active };
  });
}
