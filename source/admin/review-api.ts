import type { Rule } from "./src/pages/time-rules";

const base = {
  kind: "operational", version: 1, created_by: null, created_by_name: null,
  created_at: "2026-10-17T13:37:00Z", reason: "Начальная настройка",
  legal_source: null, legal_revision: null, legal_limits: null,
};
const shift = {clock: "working", start: 8, end: 20, timezone: "Asia/Almaty", days: [1,2,3,4,5,6,0]};
const entries: Rule[] = [
  {...base, id:"demo-schedule",key:"work_schedule",params:{...shift,hours:12}},
  {...base, id:"demo-response",key:"first_response",params:{...shift,hours:4}},
  {...base, id:"demo-task",key:"task_accept",params:{clock:"calendar",hours:2}},
  {...base, id:"demo-invite",key:"invite_expiry",params:{clock:"calendar",hours:48}},
];
export async function apiFetch(path: string, request?: {method?: string; body: Pick<Rule,"params"|"reason">}) {
  if (request?.method === "POST") {
    const previous = entries.find(rule => rule.key === path.split("/").pop());
    if (!previous) throw new Error("Регламент не найден");
    entries.unshift({...previous,...request.body,id:crypto.randomUUID(),version:previous.version+1,created_at:new Date().toISOString()});
  }
  return {items:entries.slice()};
}
