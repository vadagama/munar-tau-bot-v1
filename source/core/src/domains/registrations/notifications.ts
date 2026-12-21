import { renderNotice, type NoticeText } from "../../templates/notice.ts";
import { loadTemplateStore, type TemplateStore } from "../../templates/store.ts";
import { enqueueNotice, type NoticeOptions } from "../notifications/service.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { BotKind } from "../../bot/bots.ts";
import { langOf } from "../../bot/text.ts";
import { messageButton } from "../../templates/message.ts";
import {
  btn,
  type BotReply,
  type InlineButton,
  inlineMarkup,
  replyText,
} from "../../bot/keyboard.ts";

import { notificationParts } from "../notifications/text.ts";
export { notificationParts } from "../notifications/text.ts";

/** Клавиатуры ответа: inline-кнопки сценария. */
export interface ReplyMarkup {
  buttons?: InlineButton[][];
}

/**
 * Разметка ответа для Telegram: inline-кнопки сценария либо undefined —
 * обычное сообщение (транспорт доставки сам убирает устаревшую
 * reply-клавиатуру, см. REMOVE_KEYBOARD).
 */
export function telegramReplyMarkup(reply: BotReply): unknown | undefined {
  if (typeof reply === "string") return undefined;
  if (reply.webApp) {
    const { text, url } = reply.webApp;
    return { inline_keyboard: [[{ text, web_app: { url } }]] };
  }
  if (reply.buttons?.length) return inlineMarkup(reply.buttons);
  return undefined;
}

export async function notifyPerson(exec: DbExecutor, personId: string, message: NoticeText, key: string, options: NoticeOptions = {}): Promise<void> {
  await enqueueNotice(exec,{personId,text:message,key,...options});
}
/**
 * Синхронный ответ в чат webhook'а. Текст — реплика сценария либо {ru, kk}:
 * для локализованного уведомления язык берётся из профиля получателя.
 */
export async function notifyTelegram(
  exec: DbExecutor,
  telegramId: unknown,
  message: BotReply | NoticeText,
  key: string,
  bot: BotKind = "resident",
  templates?: TemplateStore,
  options?: { callbackMessageId?: number; templateButton?: { id: string; command: string; miniAppProfileButtonId?: string } },
): Promise<void> {
  if (!telegramId) return;
  let reply: BotReply = message as BotReply;
  let miniAppProfileButton: string | undefined;
  if (
    message && typeof message === "object" && (("ru" in message && "kk" in message) || "template" in message)
  ) {
    const loc = message as NoticeText;
    const [p] = await exec.query<{ language: string }>(
      "select language from profile where telegram_user_id=$1 and archived_at is null limit 1",
      [telegramId],
    );
    const lang = langOf(p?.language);
    const store = "template" in message ? templates ?? await loadTemplateStore(exec) : undefined;
    const body = renderNotice(loc, lang, store);
    const control = options?.templateButton;
    if (bot === "resident" && control?.miniAppProfileButtonId && "template" in message) {
      miniAppProfileButton = messageButton(store, lang, message.template, control.miniAppProfileButtonId);
    }
    reply = control && "template" in message ? {
      text: body, buttons: [[btn(messageButton(store, lang, message.template, control.id), control.command)]],
    } : body;
  }
  const text = replyText(reply);
  const markup = telegramReplyMarkup(reply);
  const parts = notificationParts(text);
  const callbackMessageId = options?.callbackMessageId;
  const edit = bot === "resident" && callbackMessageId && parts.length === 1 && typeof reply !== "string" && reply.pollAnswer
    ? { ...reply.pollAnswer, messageId: callbackMessageId }
    : null;
  for (const [index, part] of parts.entries()) {
    // Разметка уходит с последней частью: кнопки завершают сообщение.
    const partMarkup = index === parts.length - 1 ? markup : undefined;
    await exec.query(
      "insert into notification(telegram_user_id,text,dedup_key,channel,bot,reply_markup,event_ref) values ($1,$2,$3,case when exists(select 1 from profile where telegram_user_id=$1 and is_test=true and archived_at is null) then 'simulator' else 'telegram' end,$4,$5::text::jsonb,$6::text::jsonb) on conflict(dedup_key) do nothing",
      [
        telegramId,
        part,
        index === 0 ? key : `${key}:part:${index + 1}`,
        bot,
        partMarkup === undefined ? null : JSON.stringify(partMarkup),
        JSON.stringify({
          pollAnswerEdit: edit ?? undefined,
          miniAppProfileButton: partMarkup ? miniAppProfileButton : undefined,
        }),
      ],
    );
  }
}
