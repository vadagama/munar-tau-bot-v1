import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor } from "../../pdp/types.ts";
import { recipientActor } from "../notifications/service.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { idempotent } from "../requests/service.ts";
import { parseGateDateTime, parseGateId } from "./gate-input.ts";
import { isGateStaffRole } from "./gate-access.ts";

interface Barrier {
  id: string;
  name: string;
  location: string;
  active: boolean;
}

function requireSettings(actor: Actor) {
  if (!can(actor, "access_application.configure").allow || actor.person.status !== "active") {
    throw new ApiError("FORBIDDEN");
  }
}

export async function listAvailableBarriers(exec: DbExecutor, actor: Actor) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return exec.query<Omit<Barrier, "active">>(
    `select b.id,b.name,b.location from access_barrier b where b.active and exists (
       select 1 from access_barrier_shift s where s.barrier_id=b.id and s.is_test=$1 and s.ends_at > now()
     ) order by b.name,b.id`,
    [actor.person.isTest],
  );
}

export async function listGateSettings(deps: RegistryDeps, actor: Actor) {
  requireSettings(actor);
  const barriers = await deps.db.query<Barrier>("select id,name,location,active from access_barrier order by name,id");
  const shifts = await deps.db.query(
    `select id,barrier_id,is_test,starts_at,ends_at,primary_person_id,reserve_person_id
       from access_barrier_shift where ends_at > now() order by barrier_id,starts_at,id`,
  );
  const staff = await listGateStaff(deps.db);
  const applications = await deps.db.query(
    "select kind,is_test,person_id from access_application_assignment order by kind,is_test",
  );
  return { barriers, shifts, staff, applications };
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
  requireSettings(actor);
  const fields = { name: text(input, "name"), location: text(input, "location") };
  return deps.db.transaction(exec => idempotent(exec, actor, "access-application.barrier.create", key, fields, async () => {
    const [barrier] = await exec.query<Barrier>(
      "insert into access_barrier(name,location) values($1,$2) returning id,name,location,active",
      [fields.name, fields.location],
    );
    await recordAudit(deps, exec, actor, "access_application.barrier.create", "access_barrier",
      barrier!.id, [], null, fields);
    return barrier!;
  }));
}

export async function createGateShift(deps: RegistryDeps, actor: Actor, barrierId: string, input: Row, key: unknown) {
  requireSettings(actor);
  const startsAt = parseGateDateTime(input.starts_at, "Укажите начало смены с часовым поясом");
  const endsAt = parseGateDateTime(input.ends_at, "Укажите конец смены с часовым поясом");
  const primaryId = parseGateId(input.primary_person_id, "Выберите дежурного");
  const reserveId = parseGateId(input.reserve_person_id, "Выберите резервного сотрудника");
  const isTest = input.is_test;
  if (typeof isTest !== "boolean") invalid("Укажите, для какого режима задаётся смена");
  if (Date.parse(startsAt) >= Date.parse(endsAt) || primaryId === reserveId) {
    invalid("Проверьте границы смены и двух разных сотрудников");
  }
  const payload = { barrierId, startsAt, endsAt, primaryId, reserveId, isTest };
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.shift.create", key, payload, async () => {
      const [barrier] = await exec.query("select id from access_barrier where id=$1 for update", [barrierId]);
      if (!barrier) throw new ApiError("NOT_FOUND");
      const overlaps = await exec.query(
        "select id from access_barrier_shift where barrier_id=$1 and is_test=$2 and starts_at < $4 and ends_at > $3 limit 1",
        [barrierId, isTest, startsAt, endsAt],
      );
      if (overlaps.length) invalid("Эта смена пересекается с другой сменой шлагбаума");
      for (const id of [primaryId, reserveId]) {
        const staff = await recipientActor(exec, id);
        if (!staff || staff.person.isTest !== isTest ||
            !staff.assignments.some(a => isGateStaffRole(a.role))) {
          invalid("Укажите действующих сотрудников соответствующего режима");
        }
      }
      const [shift] = await exec.query<{ id: string }>(
        `insert into access_barrier_shift(barrier_id,is_test,starts_at,ends_at,primary_person_id,reserve_person_id)
         values($1,$2,$3,$4,$5,$6) returning id`,
        [barrierId, isTest, startsAt, endsAt, primaryId, reserveId],
      );
      await recordAudit(deps, exec, actor, "access_application.shift.create", "access_barrier_shift",
        shift!.id, [], null, payload);
      return { id: shift!.id, ...payload };
    });
  });
}

export async function setGateBarrierActive(deps: RegistryDeps, actor: Actor, id: string, active: unknown) {
  requireSettings(actor);
  if (typeof active !== "boolean") invalid("Укажите доступность шлагбаума");
  return deps.db.transaction(async exec => {
    const [barrier] = await exec.query<Barrier>(
      "select id,name,location,active from access_barrier where id=$1 for update", [id],
    );
    if (!barrier) throw new ApiError("NOT_FOUND");
    if (barrier.active === active) return barrier;
    if (active) {
      const [ready] = await exec.query<{ is_test: boolean; primary_person_id: string; reserve_person_id: string }>(
        `select s.is_test,s.primary_person_id,s.reserve_person_id
          from access_barrier_shift s where s.barrier_id=$1 and s.ends_at > now()
           and exists(select 1 from time_rule_version v join time_rule r on r.id=v.rule_id where r.key='gate_response')
         order by s.starts_at limit 1`,
        [id],
      );
      if (!ready) invalid("Сначала настройте смену и регламент реакции охраны");
      for (const personId of [ready.primary_person_id, ready.reserve_person_id]) {
        const staff = await recipientActor(exec, personId);
        if (!staff || staff.person.isTest !== ready.is_test || !staff.assignments.some(a => isGateStaffRole(a.role))) {
          invalid("Проверьте полномочия дежурного и резервного сотрудника");
        }
      }
    }
    await exec.query("update access_barrier set active=$2 where id=$1", [id, active]);
    await recordAudit(deps, exec, actor, "access_application.barrier.activation", "access_barrier",
      id, [], { active: barrier.active }, { active });
    return { ...barrier, active };
  });
}
