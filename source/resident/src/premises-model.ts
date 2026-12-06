import { label, premiseLabels } from "../../core/src/locales/registry";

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

export const path = "/v1/resident/premises";

export function address(item: Premises, lang: Lang) {
  const building = item.building_name && item.building_name !== item.code ? `${item.code} · ${item.building_name}` : item.code;
  return `${building} · ${label(premiseLabels, item.kind, lang)} ${item.number}`;
}
