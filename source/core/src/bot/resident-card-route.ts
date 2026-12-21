const uuidPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const sections = {
  request: "requests",
  application: "applications",
  publication: "publications",
  incident: "alerts/incident",
  outage: "alerts/outage",
  poll: "polls",
} as const;

export const ADD_PREMISES_START_PARAM = "add-premises";
export const ADD_PREMISES_ROUTE = "#premises/add";
export const residentProfileStartParam = "profile";

export function residentCardRoute(startParam: string | null): string {
  if (startParam === ADD_PREMISES_START_PARAM) return ADD_PREMISES_ROUTE;
  if (startParam === residentProfileStartParam) return "#profile";
  const match = startParam?.match(new RegExp(`^([a-z-]+)_(${uuidPattern})$`, "i"));
  const kind = match?.[1]?.toLowerCase();
  const id = match?.[2]?.toLowerCase();
  if (!kind || !id) return "";
  if (kind === "request-action") return `#requests/${id}/action`;
  if (!Object.hasOwn(sections, kind)) return "";
  return `#${sections[kind as keyof typeof sections]}/${id}`;
}
