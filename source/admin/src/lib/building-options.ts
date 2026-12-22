import { compareBuildingAddresses, formatBuildingAddress } from "../../../core/src/locales/registry";
import { ApiClientError, apiFetch } from "@munar/client/api";

export type AudienceBuilding = {
  id: string;
  code: string;
  name?: string | null;
  construction_phase?: number | null;
};

export async function loadAudienceBuildings() {
  try {
    return await apiFetch<{ items: AudienceBuilding[] }>("/v1/registry/building-options");
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
    return apiFetch<{ items: AudienceBuilding[] }>("/v1/registry/buildings");
  }
}

export function sortBuildingOptions<Value>(options: readonly { value: Value; label: unknown }[]) {
  return options
    .map(({ value, label }) => ({ value, label: formatBuildingAddress(label) }))
    .sort((a, b) => compareBuildingAddresses(a.label, b.label));
}
