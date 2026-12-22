import type { ConstructionPhaseList } from "../../../core/src/domains/registry/construction-phases";
import { ApiClientError, apiFetch } from "@munar/client/api";

export const LEGACY_CONSTRUCTION_PHASES = [1, 2, 3, 4, 5].map(id => ({ id, name: `${id}-я очередь` }));

export async function loadConstructionPhaseCatalog() {
  try {
    return await apiFetch<ConstructionPhaseList>("/v1/registry/phases");
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return undefined;
    throw error;
  }
}
