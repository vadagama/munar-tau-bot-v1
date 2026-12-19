import { compareBuildingAddresses, formatBuildingAddress, label, premiseLabels } from "../../core/src/locales/registry";

export type Lang = "ru" | "kk";
export interface Premises {
  id: string;
  premises_id: string;
  building_name: string | null;
  code: string;
  kind: string;
  number: string;
  role: string;
}
export interface Application extends Premises {
  state: string;
  version: number;
  decided_reason: string | null;
  updated_at: string;
  can_edit: boolean;
}
export interface Overview {
  premises: Premises[];
  applications: Application[];
}

export function premisesCards({ premises, applications }: Overview) {
  const cards = new Map<string, { item: Premises; application?: Application }>();
  for (const item of premises) cards.set(item.premises_id, { item });
  // API возвращает анкеты от последней обновлённой к более ранним.
  for (const application of applications) {
    const id = application.premises_id;
    const card = cards.get(id);
    if (!card?.application) cards.set(id, { item: card?.item ?? application, application });
  }
  return [...cards.values()].sort(({ item: a }, { item: b }) =>
    compareBuildingAddresses(a.code, b.code) || compareBuildingAddresses(a.kind, b.kind) ||
    compareBuildingAddresses(a.number, b.number));
}

export const path = "/v1/resident/premises";

export function address(item: Premises, lang: Lang) {
  const building = formatBuildingAddress(item.building_name?.trim() || item.code);
  const kind = label(premiseLabels, item.kind === "parking" ? "parking_slot" : item.kind, lang,
    lang === "kk" ? "үй-жай" : "помещение").toLowerCase();
  return `${building} ${kind} ${item.number}`;
}

export const premisesAccessRoute = "#profile/accesses";
