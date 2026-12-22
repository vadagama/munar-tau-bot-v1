import { isUuid } from "../../core/src/bot/text";

const sections = {
  request: "requests",
  application: "applications",
  incident: "alerts",
  outage: "alerts",
  poll: "polls",
} as const;

export type ResidentSection = typeof sections[keyof typeof sections];
export type ResidentTarget = { kind: keyof typeof sections; id: string; section: ResidentSection };

export function parseResidentTarget(value: string | null): ResidentTarget | null {
  if (!value || value.length > 48) return null;
  const delimiter = value.indexOf("_");
  const kind = value.slice(0, delimiter);
  const id = value.slice(delimiter + 1);
  if (delimiter < 0 || !Object.hasOwn(sections, kind) || !isUuid(id)) return null;
  const type = kind as keyof typeof sections;
  return { kind: type, id: id.toLowerCase(), section: sections[type] };
}

export const residentTargetStorageKey = "resident-return-target";

export function rememberResidentTarget(target: ResidentTarget | null) {
  if (target) sessionStorage.setItem(residentTargetStorageKey, `${target.kind}_${target.id}`);
  else sessionStorage.removeItem(residentTargetStorageKey);
}
