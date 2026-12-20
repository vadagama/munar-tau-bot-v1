import { t, type TemplateStore } from "./store.ts";
import type { Lang } from "../bot/text.ts";
export interface TemplateNotice {
  template: string;
  vars: Record<string, unknown>;
}
export type NoticeText = string | { ru: string; kk: string } | TemplateNotice;
export function templateNotice(
  template: string,
  vars: Record<string, unknown> = {},
): TemplateNotice {
  return { template, vars };
}
export function renderNotice(
  message: NoticeText,
  lang: Lang,
  store?: TemplateStore,
): string {
  if (typeof message === "string") return message;
  if (!("template" in message)) return message[lang];
  const { template, vars } = message;
  if (template.startsWith("notices.incidents_service_broadcast_incident_101") ||
    template === "notices.publications_service_broadcast_publication_1_pending" ||
    template === "notices.publications_service_broadcast_publication_1_restored") {
    // События, поставленные в очередь до появления охвата в шаблоне.
    return t(store, lang, template, { buildings: "—", ...vars });
  }
  return t(store, lang, template, vars);
}
