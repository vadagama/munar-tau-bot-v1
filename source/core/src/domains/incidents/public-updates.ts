import { isUuid, type Lang } from "../../bot/text.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { invalid, jsonValue } from "../registry/validation.ts";

type UpdateKind = "planned" | "plan_updated" | "incident_update" | "partial_recovery" | "recovered" | "notice";
type UpdateRow = { id: string; created_at: Date | string; text: unknown };
type StoredNotice = { template?: string; vars?: Record<string, unknown>; ru?: string; kk?: string };

export interface PublicAlertUpdate {
  id: string;
  published_at: Date | string;
  kind: UpdateKind;
  title: string;
  summary: string;
  buildings?: string;
  planned_interval?: string;
  forecast?: string;
  next_update?: string;
  restored_at?: string;
  areas?: string;
}

const kinds = new Map<string, UpdateKind>([
  ["notices.publications_service_broadcast_publication_1_pending", "planned"],
  ["notices.publications.outage_updated", "plan_updated"],
  ["notices.publications_service_broadcast_publication_1_restored", "recovered"],
  ["notices.incidents.recovery", "recovered"],
  ["notices.incidents.partial_recovery", "partial_recovery"],
]);

const literalEntities = { "&amp;": "&", "&lt;": "<", "&gt;": ">" } as const;

function publicUpdate(row: UpdateRow, lang: Lang): PublicAlertUpdate | null {
  const text = jsonValue<StoredNotice | null>(row.text);
  if (!text) return null;
  if (typeof text.template !== "string") {
    const literal = text[lang] ?? text.ru ?? text.kk;
    if (typeof literal !== "string") return null;
    // queueBroadcast escapes these three entities before saving legacy text.
    const summary = literal.replace(/&(?:amp|lt|gt);/g, match =>
      literalEntities[match as keyof typeof literalEntities]);
    return { id: row.id, published_at: row.created_at, kind: "notice", title: "", summary };
  }

  const template = text.template;
  const kind = kinds.get(template) ?? (template.startsWith("notices.incidents_service_broadcast_incident_101")
    ? "incident_update" : undefined);
  if (!kind) return null;
  const vars = text.vars ?? {};
  const field = (key: string) => typeof vars[key] === "string" ? vars[key] as string : undefined;
  return {
    id: row.id, published_at: row.created_at, kind,
    title: field("row_title") ?? "",
    summary: field("row_public_text") ?? field("row_body") ?? "",
    buildings: field("buildings"),
    planned_interval: field("interval"),
    forecast: field("row_forecast"),
    next_update: field("next_update"),
    restored_at: kind === "partial_recovery" || kind === "recovered" ? field("restored_at") : undefined,
    areas: kind === "partial_recovery" ? field("areas") : undefined,
  };
}

/** Called only after the caller authorizes reading the published parent card. */
export async function listPublicAlertUpdates(
  exec: DbExecutor,
  actor: Actor,
  target: { kind: "incident" | "outage"; id: string },
  cursor: string | null,
) {
  if (cursor !== null && !isUuid(cursor)) invalid("Некорректный курсор оповещений");
  const event = target.kind === "incident" ? "incident" : "publication";
  const column = target.kind === "incident" ? "incident_id" : "publication_id";
  const pageSize = 20;
  const rows = await exec.query<UpdateRow>(
    `select b.id,b.created_at,b.text from broadcast b
     where b.${column}=$1 and b.event_type=$2 and b.is_test=$3 and b.financial_version_id is null
       and ($5::uuid is null or (b.created_at,b.id) < (
         select a.created_at,a.id from broadcast a
         where a.id=$5 and a.${column}=$1 and a.event_type=$2 and a.is_test=$3 and a.financial_version_id is null
       ))
       and exists (
         select 1 from jsonb_array_elements(b.scope) s
         join premises p on p.building_id=(s->>'building_id')::uuid
         join connection c on c.premises_id=p.id
         where c.person_id=$4 and c.status='active' and p.status='active' and p.is_test=$3
           and (c.start_date is null or c.start_date <= (now() at time zone 'Asia/Almaty')::date)
           and (c.end_date is null or c.end_date >= (now() at time zone 'Asia/Almaty')::date)
           and (jsonb_array_length(s->'premises_ids')=0 or s->'premises_ids' ? p.id::text)
       )
     order by b.created_at desc,b.id desc limit $6`,
    [target.id, event, actor.person.isTest, actor.person.id, cursor, pageSize + 1],
  );
  const page = rows.slice(0, pageSize);
  return {
    items: page.map(row => publicUpdate(row, actor.profile.language)).filter(update => update !== null),
    next_cursor: rows.length > pageSize ? page.at(-1)?.id ?? null : null,
  };
}
