import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor } from "../../pdp/types.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { idempotent } from "../requests/service.ts";
import { parseGateId } from "./gate-input.ts";
import { BARRIER_KINDS, barrierNeedsBuilding, type ApplicationVariant, type BarrierKind } from "./settings-catalog.ts";

interface Barrier {
  id: string;
  name: string;
  location: string;
  kind: BarrierKind;
  active: boolean;
  building_id: string | null;
}

export function requireApplicationSettings(actor: Actor) {
  if (!can(actor, "access_application.configure").allow || actor.person.status !== "active") {
    throw new ApiError("FORBIDDEN");
  }
}

export async function listAvailableBarriers(exec: DbExecutor, actor: Actor, variant?: Pick<ApplicationVariant, "barrier_ids"> | null) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return exec.query<Pick<Barrier, "id" | "name" | "location">>(
    `select b.id,b.name,b.location from access_barrier b where b.active and
       (case when cardinality($2::uuid[])>0 then b.id=any($2::uuid[]) else b.kind='barrier' end) and ($3 or exists (
       select 1 from access_application_assignment a where a.kind='gate_opening' and a.is_test=$1
     )) order by b.name,b.id`,
    [actor.person.isTest, variant?.barrier_ids ?? [], !!variant],
  );
}

export async function listGateSettings(deps: RegistryDeps, actor: Actor) {
  requireApplicationSettings(actor);
  const [barriers, buildings] = await Promise.all([
    deps.db.query<Barrier>("select id,name,location,kind,active,building_id from access_barrier order by name,id"),
    deps.db.query<{ id: string; name: string }>("select id,coalesce(nullif(trim(name),''),code) as name from building_with_address order by name,id"),
  ]);
  return { barriers, buildings };
}

export async function listGateStaff(exec: DbExecutor) {
  return exec.query<{ id: string; full_name: string; is_test: boolean }>(
    `select n.id,n.full_name,n.is_test from person n where n.status='active'
      and exists(select 1 from profile p where p.person_id=n.id and p.archived_at is null and p.is_test=n.is_test)
      and exists(select 1 from staff_assignment a where a.person_id=n.id and a.status='active'
        and a.role in ('chairman','administrator','deputy','duty','executor')
        and (a.valid_from is null or a.valid_from <= now())
        and (a.valid_until is null or a.valid_until > now()))
      order by n.full_name,n.id`,
  );
}

export async function createGateBarrier(deps: RegistryDeps, actor: Actor, input: Row, key: unknown) {
  requireApplicationSettings(actor);
  const kind = input.kind === undefined ? "barrier" : input.kind;
  if (typeof kind !== "string" || !Object.hasOwn(BARRIER_KINDS, kind)) invalid("Выберите тип ограждения");
  const buildingId = barrierNeedsBuilding(kind) ? parseGateId(input.building_id, "Выберите здание") : null;
  const fields = {
    ...(buildingId ? { building_id: buildingId } : {}),
    name: text(input, "name"),
    location: input.location === undefined || input.location === "" ? "" : text(input, "location"),
    ...(input.kind === undefined ? {} : { kind }),
  };
  return deps.db.transaction(exec => idempotent(exec, actor, "access-application.barrier.create", key, fields, async () => {
    if (buildingId) {
      const [building] = await exec.query("select id from building_with_address where id=$1 for key share", [buildingId]);
      if (!building) invalid("Выберите существующее здание");
    }
    const [barrier] = await exec.query<Barrier>(
      "insert into access_barrier(name,location,kind,building_id) values($1,$2,$3,$4) returning id,name,location,kind,active,building_id",
      [fields.name, fields.location, kind, buildingId],
    );
    await recordAudit(deps, exec, actor, "access_application.barrier.create", "access_barrier",
      barrier!.id, buildingId ? [buildingId] : [], null, fields);
    return barrier!;
  }));
}

export async function setGateBarrierActive(deps: RegistryDeps, actor: Actor, id: string, active: unknown) {
  requireApplicationSettings(actor);
  if (typeof active !== "boolean") invalid("Укажите доступность ограждения");
  return deps.db.transaction(async exec => {
    const [barrier] = await exec.query<Barrier>(
      "select id,name,location,kind,active,building_id from access_barrier where id=$1 for update", [id],
    );
    if (!barrier) throw new ApiError("NOT_FOUND");
    if (barrier.active === active) return barrier;
    await exec.query("update access_barrier set active=$2 where id=$1", [id, active]);
    await recordAudit(deps, exec, actor, "access_application.barrier.activation", "access_barrier",
      id, [], { active: barrier.active }, { active });
    return { ...barrier, active };
  });
}
