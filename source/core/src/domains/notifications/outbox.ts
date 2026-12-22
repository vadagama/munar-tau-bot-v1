import type { PollNoticeEvent } from "../polls/notices.ts";
import type { NoticeText } from "../../templates/notice.ts";
import type { AudienceScope } from "../incidents/audience.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { EventType } from "./policy.ts";
import type { BotKind } from "../../bot/bots.ts";

export interface NoticeOptions {
  accessApplicationId?: string;
  accessApplicationManager?: boolean;
  initiativeId?: string;
  initiativeReview?: boolean;
  moderationActionId?: string;
  pollId?: string;
  pollEvent?: PollNoticeEvent;
  financialVersionId?: string;
  financialObligationId?: string;
  documentId?: string;
  scope?: AudienceScope[];
  incidentId?: string;
  signalId?: string;
  publicationId?: string;
  publicationAttachmentId?: string;
  type?: EventType;
  requestId?: string;
  messageId?: string;
  miniAppRequestAction?: boolean;
  miniAppAddPremises?: boolean;
  taskId?: string;
  registrationAccess?: { premisesId: string | null; role: string };
  audience?: "personal" | "resident" | "staff" | "publication";
  /** Канал-бот доставки (ADR-009): по умолчанию — бот жителей. */
  bot?: BotKind;
  important?: boolean;
  buildingIds?: string[];
  isTest?: boolean;
}
export type Notice =
  & NoticeOptions
  & {
    personId: string;
    key: string;
  }
  & (
    | { text: NoticeText; template?: never; vars?: never }
    | { template: string; vars: Record<string, unknown>; text?: never }
  );

/** Вызывается в бизнес-транзакции; сеть выполняется только диспетчером. */
export async function enqueueNotice(exec: DbExecutor, notice: Notice) {
  await exec.query(
    "insert into outbox(event_type,payload,dedup_key) values ('notification.requested',$1::text::jsonb || jsonb_build_object('isTest',coalesce(($1::text::jsonb->>'isTest')::boolean,(select is_test from person where id=$3))),$2) on conflict(dedup_key) where dedup_key is not null do nothing",
    [
      JSON.stringify(noticePayload(notice)),
      notice.key,
      notice.personId,
    ],
  );
}
function noticePayload(notice:Notice) {
  return notice.text && typeof notice.text==="object" && "template" in notice.text
    ? {...notice,...notice.text,text:undefined}:notice;
}
/** Общая атомарная постановка небольшого списка: один SQL roundtrip на всех
 * участников события, а не отдельный запрос на каждого из нескольких сотен. */
export async function enqueueNoticeBatch(exec:DbExecutor,notices:readonly Notice[]):Promise<void> {
  if(!notices.length)return;
  if(notices.some(notice=>!notice.key.trim()))throw new Error("Пустой ключ уведомления");
  await exec.query(`insert into outbox(event_type,payload,dedup_key)
    select 'notification.requested',n.value || jsonb_build_object('isTest',coalesce((n.value->>'isTest')::boolean,p.is_test)),n.value->>'key'
    from jsonb_array_elements($1::text::jsonb) n(value) join person p on p.id=(n.value->>'personId')::uuid
    on conflict(dedup_key) where dedup_key is not null do nothing`,[JSON.stringify(notices.map(noticePayload))]);
}
