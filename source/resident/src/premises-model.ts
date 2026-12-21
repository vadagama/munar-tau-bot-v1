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

function displayBuildingAddress(value: string | null) {
  const address = formatBuildingAddress(value);
  // Та же форма технического кода, что в представлении building_with_address.
  return /^(?:дом\s+|үй\s+)?(?:корпус\s+)?\d+[a-z]+\d*$/i.test(address) ? "" : address;
}

export function buildingAddress(name: string | null, code: string) {
  return displayBuildingAddress(name) || displayBuildingAddress(code);
}

export function address(item: Pick<Premises, "building_name" | "code" | "kind" | "number">, lang: Lang) {
  const building = buildingAddress(item.building_name, item.code) ||
    (lang === "kk" ? "Мекенжай көрсетілмеген" : "Адрес не указан");
  const kind = label(premiseLabels, item.kind === "parking" ? "parking_slot" : item.kind, lang,
    lang === "kk" ? "үй-жай" : "помещение").toLowerCase();
  return `${building} ${kind} ${item.number}`;
}

export const premisesAccessRoute = "#profile/accesses";
