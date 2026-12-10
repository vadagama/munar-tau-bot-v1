import type { DbExecutor } from "../../db/client.ts";
import type { Actor, StaffRole } from "../../pdp/types.ts";

export function isGateStaffRole(role: StaffRole): boolean {
  return ["chairman", "duty", "executor", "administrator", "deputy"].includes(role);
}

export function canManageGate(actor: Actor, buildingId: string | null, commonGate = false): boolean {
  return actor.assignments.some(a => a.role === "chairman" || (
    (a.role === "administrator" || a.role === "deputy") && (buildingId === null ? commonGate : a.scopeBuildingIds?.includes(buildingId))
  ));
}

export function canHandleGateApplication(actor: Actor | null, buildingId: string | null, isTest: boolean, commonGate = false): boolean {
  return !!actor && actor.person.status === "active" && actor.person.isTest === isTest &&
    actor.assignments.some(({ role, scopeBuildingIds }) =>
      isGateStaffRole(role) && (role === "chairman" ||
        (buildingId === null ? commonGate : scopeBuildingIds?.includes(buildingId)))
    );
}

export async function gateNoticeAllowed(
  exec: DbExecutor,
  actor: Actor,
  id: string,
  audience: "personal" | "resident" | "staff" | "publication" | undefined,
  manager = false,
): Promise<boolean> {
  if (actor.person.status !== "active") return false;
  const [application] = await exec.query<{
    author_person_id: string; assigned_person_id: string; building_id: string | null; state: string; kind: string;
  }>(
    `select author_person_id, assigned_person_id, building_id, state, kind
       from access_application where id = $1 and is_test = $2`,
    [id, actor.person.isTest],
  );
  if (!application) return false;
  if (manager) return audience === "staff" && application.state === "awaiting_confirmation" && canManageGate(actor, application.building_id, application.kind === "gate_opening");
  if (audience === "resident") return actor.person.id === application.author_person_id;
  return audience === "staff" && application.state !== "draft" && actor.person.id === application.assigned_person_id &&
    canHandleGateApplication(actor, application.building_id, actor.person.isTest, application.kind === "gate_opening");
}
