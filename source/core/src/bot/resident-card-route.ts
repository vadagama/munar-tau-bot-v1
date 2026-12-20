const uuidPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const sections = {
  request: "requests",
  application: "applications",
  publication: "publications",
  incident: "alerts/incident",
  outage: "alerts/outage",
  poll: "polls",
} as const;

export function residentCardRoute(startParam: string | null): string {
  const match = startParam?.match(new RegExp(`^([a-z-]+)_(${uuidPattern})$`, "i"));
  const kind = match?.[1]?.toLowerCase();
  const id = match?.[2]?.toLowerCase();
  if (!kind || !id) return "";
  if (kind === "request-action") return `#requests/${id}/action`;
  if (!Object.hasOwn(sections, kind)) return "";
  return `#${sections[kind as keyof typeof sections]}/${id}`;
}
