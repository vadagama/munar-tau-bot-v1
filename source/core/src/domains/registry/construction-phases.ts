import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { registryScope } from "./access.ts";
import { lockAudience } from "./audience-lock.ts";
import { recordAudit, type RegistryDeps } from "./service.ts";

export interface ConstructionPhase {
  id: number;
  name: string;
}

export interface ConstructionPhaseList {
  items: ConstructionPhase[];
  can_edit: boolean;
}

function canEditPhases(actor: Actor) {
  return !actor.emulation && actor.assignments.some(assignment => assignment.role === "chairman");
}

export async function listConstructionPhases(deps: RegistryDeps, actor: Actor): Promise<ConstructionPhaseList> {
  registryScope(actor);
  const items = await deps.db.query<ConstructionPhase>("select id, name from construction_phase order by id");
  return { items, can_edit: canEditPhases(actor) };
}

export async function changeConstructionPhase(
  deps: RegistryDeps,
  actor: Actor,
  phaseId: string,
  operation: { kind: "rename"; name: unknown } | { kind: "delete" },
): Promise<ConstructionPhase | { deleted: true }> {
  if (!canEditPhases(actor)) throw new ApiError("FORBIDDEN");
  if (!/^[1-5]$/.test(phaseId)) throw new ApiError("NOT_FOUND");
  const id = Number(phaseId);
  const name = operation.kind === "rename" && typeof operation.name === "string" ? operation.name.trim() : "";
  if (operation.kind === "rename" && (!name || name.length > 120)) {
    throw new ApiError("VALIDATION_FAILED", "Введите название очереди длиной до 120 символов");
  }

  try {
    return await deps.db.transaction(async exec => {
      await lockAudience(exec);
      const [before] = await exec.query<ConstructionPhase>(
        "select id, name from construction_phase where id=$1 for update",
        [id],
      );
      if (!before) throw new ApiError("NOT_FOUND", "Очередь не найдена");

      const buildings = await exec.query<{ id: string }>("select id from building where construction_phase=$1", [id]);
      const after = operation.kind === "rename" ? { id, name } : null;
      if (after) {
        await exec.query("update construction_phase set name=$2 where id=$1", [id, name]);
      } else {
        await exec.query("delete from construction_phase where id=$1", [id]);
      }
      await recordAudit(deps, exec, actor, `registry.phase.${operation.kind}`, "construction_phase",
        null, buildings.map(building => building.id), before, after);
      return after ?? { deleted: true };
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      throw new ApiError("VALIDATION_FAILED", "Очередь с таким названием уже существует");
    }
    throw error;
  }
}
