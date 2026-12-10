import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { enqueueNotice } from "../notifications/service.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { checkVersion } from "../requests/fsm.ts";
import { canHandleGateApplication } from "./gate-access.ts";

export async function acceptGateApplication(deps: RegistryDeps, actor: Actor, id: string, expectedVersion: unknown) {
  return deps.db.transaction(async exec => {
    const [app] = await exec.query<{
      number: string; building_id: string | null; version: number; state: string; kind: string;
    }>(
      `select number,building_id,version,state,kind
         from access_application
        where id=$1 and is_test=$2 and assigned_person_id=$3 for update`,
      [id, actor.person.isTest, actor.person.id],
    );
    if (!app || !canHandleGateApplication(actor, app.building_id, actor.person.isTest, app.kind === "gate_opening")) throw new ApiError("NOT_FOUND");
    checkVersion(app.version, expectedVersion);
    if (app.state !== "new") throw new ApiError("INVALID_TRANSITION", "Назначение уже изменилось");
    const [accepted] = await exec.query<{ id: string; state: "in_work"; version: number }>(
      `update access_application set state='in_work',accepted_at=clock_timestamp(),version=version+1
        where id=$1 and ((kind<>'gate_opening' and not reserve_escalation) or reserved_at is not null or manual_after_expiry or reaction_due_at > clock_timestamp()) returning id,state,version`,
      [id],
    );
    if (!accepted) throw new ApiError("INVALID_TRANSITION", "Срок принятия истёк");
    await recordAudit(deps, exec, actor, "access_application.accept", "access_application",
      id, app.building_id ? [app.building_id] : [], { state: "new" }, { state: "in_work", version: accepted.version });
    return { ...accepted, number: app.number };
  });
}

export async function sweepGateReactions(deps: RegistryDeps, deadline = Date.now() + 10000) {
  if (Date.now() >= deadline) return 0;
  return deps.db.transaction(async exec => {
    const apps = await exec.query<{
      id: string; number: string; kind: string; assigned_person_id: string; reserve_person_id: string; is_test: boolean;
      building_id: string | null;
    }>(
      `select id,number,kind,assigned_person_id,reserve_person_id,is_test,building_id from access_application
        where (kind='gate_opening' or reserve_escalation) and state='new' and reserved_at is null and not manual_after_expiry
          and reaction_due_at <= statement_timestamp()
        order by reaction_due_at,id for update skip locked limit 20`,
    );
    let moved = 0;
    for (const app of apps) {
      if (Date.now() >= deadline) break;
      await exec.query(
        `update access_application set assigned_person_id=reserve_person_id,reserved_at=clock_timestamp(),
          version=version+1 where id=$1`,
        [app.id],
      );
      await deps.audit.append(exec, {
        action: "access_application.assign_reserve", entityType: "access_application", entityId: app.id,
        actorPersonId: null, actorProfileId: null, emulationSessionId: null, emulatedPersonId: null,
        before: { assigned_person_id: app.assigned_person_id }, after: { assigned_person_id: app.reserve_person_id },
        reason: "Истёк срок реакции дежурного", scopeBuildings: app.building_id ? [app.building_id] : [], meta: {},
      });
      await enqueueNotice(exec, {
        type: "access_application", personId: app.reserve_person_id, key: `access-application:${app.id}:reserve`,
        accessApplicationId: app.id, audience: "staff", bot: "worker", isTest: app.is_test, important: true,
        template: app.kind === "gate_opening" ? "notices.access_application.reserve" : "notices.access_application.pass_assigned", vars: { number: app.number },
      });
      moved++;
    }
    return moved;
  });
}
