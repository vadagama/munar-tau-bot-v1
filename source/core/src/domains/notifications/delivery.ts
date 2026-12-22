import { loadTemplateStore } from "../../templates/store.ts";
import { templateNotice } from "../../templates/notice.ts";
import { emergencyDeliveryFailure } from "../incidents/failures.ts";
import { informTaskManagers } from "../tasks/timing.ts";
import { TASK_SELECT, type TaskRow } from "../tasks/access.ts";
import { deliveryFailed } from "../../locales/notifications.ts";
import { informManagers } from "../requests/service.ts";
import type { RequestRow } from "../requests/access.ts";
import { type DigestItem, digestText } from "./digest.ts";
import type { RegistryDeps } from "../registry/service.ts";
import {
  syncResidentChatMenu,
  type ChatMenuSync,
} from "../../bot/chat-menu.ts";
import { jsonValue, type Row } from "../registry/validation.ts";
import type { BotKind } from "../../bot/bots.ts";
import { isPlaceholderTelegramId } from "../../bot/bots.ts";
import { REMOVE_KEYBOARD } from "../../bot/keyboard.ts";
import { workerMiniAppMarkup } from "./worker-mini-app.ts";
import { residentMiniAppMarkup } from "./mini-app.ts";
import {
  noticeAllowed,
  type NoticeOptions,
  preference,
  recipientActor,
} from "./service.ts";
import { type EventType, retryPolicy } from "./policy.ts";
import { resolvePublicationFile, type PublicationDeliveryFile } from "./publication-files.ts";
import type { FileStorage } from "../requests/files.ts";
import { actorForTelegram } from "../../bot/registration.ts";
import { getPoll } from "../polls/service.ts";
import { ApiError } from "../../errors/api.ts";

interface PollAnswerEdit { pollId: string; version: number; messageId: number }
/** Отправка с необязательной разметкой клавиатуры (срез UX B). */
export interface TelegramSender {
  (
    telegramId: string,
    text: string,
    bot: BotKind,
    replyMarkup?: unknown,
    editMessageId?: number,
  ): Promise<void>;
}
/** At-least-once: Telegram не поддерживает ключ идемпотентности отправки. */
export async function sendNotifications(
  deps: RegistryDeps,
  send: TelegramSender,
  deadline = Date.now() + 45000,
  syncCommands?: ChatMenuSync,
  publicationFiles?: { storage: FileStorage; send: (chatId: string, bot: BotKind, file: PublicationDeliveryFile) => Promise<void> },
  accessApplicationsOnly = false,
  residentMiniAppBot?: string,
  workerMiniAppOrigin?: string,
): Promise<number> {
  // После падения воркера: ограничить попытки, не создавать бесконечный lease-цикл.
  await deps.db.query(
    "update notification set state=case when attempts>=5 then 'failed' else 'queued' end,last_error='DELIVERY_INTERRUPTED',lease_token=null where state='sending' and next_attempt_at<now()",
  );
  const templates = await loadTemplateStore(deps.db);
  let sent = 0;
  for (let i = 0; i < 20 && Date.now() + 1000 < deadline; i++) {
    const token = crypto.randomUUID();
    const row = await deps.db.transaction(async (exec) => {
      const [n] = await exec.query<Row>(
        `select * from notification where state='queued' and next_attempt_at<=now()
         ${accessApplicationsOnly ? "and event_type='access_application'" : ""}
         order by priority,created_at for update skip locked limit 1`,
      );
      if (n) {
        await exec.query(
          "update notification set state='sending',attempts=attempts+1,next_attempt_at=now()+interval '5 minutes',lease_token=$2 where id=$1",
          [n.id, token],
        );
      }
      return n;
    });
    if (!row) break;
    try {
      const ref = jsonValue<NoticeOptions & {
        items?: DigestItem[];
        day?: string;
        pollAnswerEdit?: PollAnswerEdit;
        miniAppRequestAction?: boolean;
        miniAppProfileButton?: string;
      }>(row.event_ref ?? {});
      let actor: Awaited<ReturnType<typeof recipientActor>> = null;
      if (row.recipient_person_id) {
        actor = await recipientActor(
          deps.db,
          String(row.recipient_person_id),
        );
        if (
          !actor || !await noticeAllowed(deps.db, actor, {
            accessApplicationId: ref.accessApplicationId,
            accessApplicationManager: ref.accessApplicationManager,
            taskId: row.task_id as string | undefined,
            requestId: row.request_id as string | undefined,
            audience: row.audience as
              | "personal"
              | "resident"
              | "staff"
              | "publication",
            isTest: Boolean(row.is_test),
            buildingIds: ref.buildingIds,
            registrationAccess: ref.registrationAccess,
            type: row.event_type as EventType,
            signalId: ref.signalId,
            scope: ref.scope,
            incidentId: ref.incidentId,
            publicationId: ref.publicationId,
            documentId: ref.documentId,
            financialObligationId: ref.financialObligationId,
            financialVersionId: ref.financialVersionId,
            pollId:ref.pollId,pollEvent:ref.pollEvent,moderationActionId:ref.moderationActionId,initiativeId:ref.initiativeId,initiativeReview:ref.initiativeReview,
          }) ||
          await preference(
              deps.db,
              actor.person.id,
              row.event_type as EventType,
            ) === "off"
        ) {
          await deps.db.query(
            "update notification set state='canceled',last_error='RECIPIENT_UNAVAILABLE',lease_token=null where id=$1 and lease_token=$2",
            [row.id, token],
          );
          continue;
        }
        if (row.event_type === "digest") {
          const text = await digestText(
            deps.db,
            actor,
            ref.items ?? [],
            ref.day,
            templates,
          );
          if (!text) {
            await deps.db.query(
              "update notification set state='canceled',lease_token=null where id=$1 and lease_token=$2",
              [row.id, token],
            );
            continue;
          }
          row.text = text;
        }
        const [profile] = await deps.db.query<{ telegram_user_id: string }>(
          "select telegram_user_id from profile where id=$1 and archived_at is null",
          [actor.profile.id],
        );
        if (!profile) throw new Error("RECIPIENT_UNAVAILABLE");
        row.telegram_user_id = profile.telegram_user_id;
        if (actor.person.isTest) row.channel = "simulator";
      }
      const [profile] = await deps.db.query<Row>(
        "select is_test from profile where telegram_user_id=$1 and archived_at is null",
        [row.telegram_user_id],
      );
      if (isPlaceholderTelegramId(String(row.telegram_user_id))) {
        // Страховка доставки: заглушечный id не уходит в реальную отправку и
        // не ретраится (инцидент 2026-10-23: 239 провальных доставок на
        // сид-заглушки с каскадом followup-задач). canceled — не failed:
        // важные уведомления без доставки видны по last_error, но без шума.
        await deps.db.query(
          "update notification set state='canceled',last_error='PLACEHOLDER_TELEGRAM_ID',lease_token=null where id=$1 and lease_token=$2",
          [row.id, token],
        );
        continue;
      }
      const directDelivery =
        row.channel !== "simulator" && !row.is_test && !profile?.is_test &&
        Number(row.telegram_user_id) > 0;
      if (directDelivery) {
        // Сообщение без своей разметки уносит REMOVE_KEYBOARD: у клиентов со
        // старых версий оставалось постоянное reply-меню. Когда клавиатуры нет,
        // это no-op, поэтому безопасно для каждого сообщения.
        const chatId = String(row.telegram_user_id);
        const bot = (row.bot as BotKind) ?? "resident";
        if (ref.publicationAttachmentId) {
          if (!publicationFiles || !actor) throw new Error("PUBLICATION_FILE_DELIVERY_UNAVAILABLE");
          const file = await resolvePublicationFile(deps, publicationFiles.storage, actor, ref);
          if (!file) {
            await deps.db.query(
              "update notification set state='canceled',last_error='PUBLICATION_FILE_UNAVAILABLE',lease_token=null where id=$1 and lease_token=$2",
              [row.id, token],
            );
            continue;
          }
          await publicationFiles.send(chatId, bot, file);
        } else if (ref.pollAnswerEdit && bot === "resident") {
          const edit = ref.pollAnswerEdit;
          const voter = await actorForTelegram(deps, chatId);
          const current = voter ? await getPoll(deps, voter, edit.pollId).catch(error => {
            if (error instanceof ApiError && error.code === "NOT_FOUND") return null;
            throw error;
          }) : null;
          if (!current?.own_answer?.included || current.own_answer.version !== edit.version || !current.can_answer) {
            await deps.db.query(
              "update notification set state='canceled',last_error='POLL_REPLY_OUTDATED',lease_token=null where id=$1 and lease_token=$2",
              [row.id, token],
            );
            continue;
          }
          await send(chatId, String(row.text), bot, row.reply_markup ?? REMOVE_KEYBOARD, edit.messageId);
        } else {
          const markup = row.reply_markup ?? REMOVE_KEYBOARD;
          const outgoing = bot === "resident" && (row.recipient_person_id || ref.miniAppProfileButton)
            ? residentMiniAppMarkup(residentMiniAppBot, markup, {
              request: row.event_type !== "request.required" || ref.miniAppRequestAction ? row.request_id : undefined,
              application: ref.accessApplicationId, incident: ref.incidentId,
              outage: ref.publicationId, poll: ref.pollId, profileButton: ref.miniAppProfileButton,
            })
            : bot === "worker" && row.recipient_person_id && actor
            ? workerMiniAppMarkup(workerMiniAppOrigin, markup, {
              application: ref.accessApplicationId, task: row.task_id,
              request: actor.assignments.some(({ role }) => ["deputy","administrator","chairman"].includes(role)) ? row.request_id : undefined,
            }, actor.profile.language)
            : markup;
          await send(chatId, String(row.text), bot, outgoing);
        }
        // Один jobs lease на проект; не более 20 отправок/с, личные перед сводкой.
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await deps.db.query(
        "update notification set state='sent',sent_at=now(),last_error=null,lease_token=null where id=$1 and lease_token=$2",
        [row.id, token],
      );
      if (directDelivery && !ref.publicationAttachmentId && !ref.pollAnswerEdit && row.bot === "resident" && syncCommands) {
        // Нативное меню команд чата подводим к состоянию регистрации после
        // успешной доставки (REG-01/02). Синк вне транзакции и после записи
        // sent: сбой не ретраит уведомление и не теряет его статус, флаг
        // остаётся прежним до следующей доставки.
        try {
          await syncResidentChatMenu(
            deps.db,
            String(row.telegram_user_id),
            syncCommands,
          );
        } catch (error) {
          console.error(
            "Не удалось синхронизировать меню чата:",
            error instanceof Error ? error.message : error,
          );
        }
      }
      sent++;
    } catch (error) {
      const policy = retryPolicy(
        Number(row.attempts) + 1,
        error as { retryAfter?: number; blocked?: boolean },
      );
      await deps.db.query(
        "update notification set state=$2,last_error=$3,next_attempt_at=now()+$4*interval '1 second',lease_token=null where id=$1 and lease_token=$5",
        [
          row.id,
          policy.failed ? "failed" : "queued",
          policy.code,
          policy.delay,
          token,
        ],
      );
    }
  }
  // NTF-02: одна задача контакта на окончательную ошибку, включая прерванные доставки.
  await deps.db.transaction(async (exec) => {
    const created = await exec.query<{ notification_id: string }>(
      `insert into notification_followup(notification_id) select n.id from notification n where n.state='failed' and n.important and not exists(select 1 from notification_followup f where f.notification_id=n.id) order by n.created_at limit 100 on conflict(notification_id) do nothing returning notification_id`,
    );
    for (const item of created) {
      await emergencyDeliveryFailure(exec, item.notification_id);
      const [task] = await exec.query<TaskRow>(
        `${TASK_SELECT} join notification n on n.task_id=t.id where n.id=$1`,
        [item.notification_id],
      );
      if (task) {
        const message = templateNotice("notices.tasks_delivery_failed", {
          number: task.number,
        });
        await informTaskManagers(
          exec,
          task,
          message,
          `delivery-failed:${item.notification_id}:deputy`,
          "deputy",
        );
        await informTaskManagers(
          exec,
          task,
          message,
          `delivery-failed:${item.notification_id}:chairman`,
          "chairman",
        );
      }
      const [request] = await exec.query<RequestRow>(
        "select r.* from notification n join request r on r.id=n.request_id where n.id=$1",
        [item.notification_id],
      );
      if (request) {
        await informManagers(
          exec,
          request,
          deliveryFailed(request.number),
          `delivery-failed:${item.notification_id}`,
        );
      }
    }
  });
  return sent;
}
