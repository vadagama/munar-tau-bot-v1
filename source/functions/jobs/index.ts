import { processReportExports } from "../../core/src/domains/reports/jobs.ts";
import { expireDemoTechAdmins } from "../../core/src/domains/admin/demo-tech-admin.ts";
import { sweepGateReactions } from "../../core/src/domains/access-applications/gate-reaction.ts";
import { sweepApplicationReminders } from "../../core/src/domains/access-applications/application-reminders.ts";
import { captureReportKpi } from "../../core/src/domains/reports/history.ts";
import { reconcileInitiativeSupport } from "../../core/src/domains/initiatives/reconcile.ts";
import { reconcileOpenPolls } from "../../core/src/domains/polls/reconcile.ts";
import { closeDuePolls } from "../../core/src/domains/polls/jobs.ts";
import { publishScheduled } from "../../core/src/domains/publications/jobs.ts";
import { reopenFinancialObligations, sweepFinancialObligations } from "../../core/src/domains/publications/financial-jobs.ts";
import { sweepEmergencies } from "../../core/src/domains/incidents/jobs.ts";
import { fanoutBroadcasts } from "../../core/src/domains/incidents/broadcast.ts";
import {
  enqueueSchedules,
  processScheduledJobs,
} from "../../core/src/domains/tasks/schedule.ts";
import { sweepTaskTimers } from "../../core/src/domains/tasks/timing.ts";
import { dispatchNotices } from "../../core/src/domains/notifications/service.ts";
import { sweepDigests } from "../../core/src/domains/notifications/digest.ts";
import { sweepConfirmationTimers } from "../../core/src/domains/timing/request-timers.ts";
import { sweepRequests } from "../../core/src/domains/requests/jobs.ts";
import { processRequestUploads } from "../../core/src/bot/request-files.ts";
import { botTokenEnv, type BotKind } from "../../core/src/bot/bots.ts";
import { createFileStorage } from "../_shared/file-storage.ts";
import { processImportBatches } from "../../core/src/domains/registry/import.ts";
import { createDbClient } from "../../core/src/db/client.ts";
import { SqlAuditRepo } from "../../core/src/domains/audit/repo.ts";
import { isFrankfurtDemo, requireEnv } from "../../core/src/config/env.ts";
import {
  sendNotifications,
  sweepRegistrations,
  type TelegramSender,
} from "../../core/src/domains/registrations/jobs.ts";
import {
  RESIDENT_MENU_REGISTERED,
  RESIDENT_MENU_UNREGISTERED,
  type BotCommandItem,
  type ChatMenuSync,
} from "../../core/src/bot/chat-menu.ts";
import type { RegistryDeps } from "../../core/src/domains/registry/service.ts";
// Функция jobs — фоновый обработчик по расписанию (LLD-01 §2, LLD-04 §1–3).
// VS-2: свип регистрации, проверка импорта и доставка уведомлений.
//
// Защита (LLD-01 §2): verify_jwt = true (сервисный JWT платформой) + свой
// заголовок x-jobs-secret (значение — из env, регистрируется cron-заданием
// через Vault; шаблон — db/migrations/0002_schedule.sql).
// Бюджет вызова: порции до ~50 с и завершение — норма для VS-1+ (LLD-04 §1).

import { type EnvSource } from "../../core/src/config/env.ts";
import { ApiError, toErrorResponse } from "../../core/src/errors/api.ts";
import { telegramSendPublicationFile } from "./publication-media.ts";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/**
 * Отправка sendMessage с разметкой HTML, выключенным превью ссылок и
 * необязательной клавиатурой (срез UX B). Если Telegram отклонил запрос
 * (400 — например, в тексте случайный «<» или сломана разметка), сообщение
 * повторяется: с клавиатурой без parse_mode, затем совсем без клавиатуры —
 * доставка важнее оформления.
 */
export async function telegramSendMessage(
  token: string,
  chatId: string,
  text: string,
  replyMarkup?: unknown,
  editMessageId?: number,
): Promise<void> {
  const base: Record<string, unknown> = { chat_id: chatId, text };
  const attempts: Record<string, unknown>[] = [
    {
      ...base,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(replyMarkup === undefined ? {} : { reply_markup: replyMarkup }),
    },
  ];
  if (editMessageId !== undefined) {
    const response = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...attempts[0], message_id: editMessageId }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.ok && result.ok === true) return;
    if (response.status !== 400) throw telegramDeliveryError(response, result);
    if (typeof result.description === "string" && /message is not modified/i.test(result.description)) return;
    // Telegram окончательно отклонил правку. Та же запись отправляет подтверждение отдельно.
  }
  // Отказ 400: без parse_mode, но с клавиатурой; затем совсем без клавиатуры.
  if (replyMarkup !== undefined) attempts.push({ ...base, reply_markup: replyMarkup });
  attempts.push({ ...base });
  let response!: Response;
  let result: Record<string, unknown> = {};
  for (const payload of attempts) {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    response = res;
    result = await res.json().catch(() => ({}));
    if (res.ok && result.ok === true) return;
    if (res.status !== 400) break;
  }
  if (!response.ok || result.ok !== true) {
    throw telegramDeliveryError(response, result);
  }
}

function telegramDeliveryError(response: Response, result: Record<string, unknown>) {
  const parameters = result.parameters as { retry_after?: number } | undefined;
  return Object.assign(new Error(`TELEGRAM_${response.status}`), {
    retryAfter: parameters?.retry_after,
    blocked: response.status === 403,
  });
}

export const JOBS_SECRET_ENV = "X_JOBS_SECRET";

async function telegramApi(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    },
  );
  const result = await response.json().catch(() => ({})) as { ok?: boolean };
  if (!response.ok || result.ok !== true) {
    throw new Error(`TELEGRAM_${response.status}`);
  }
}

/**
 * Синхронизация нативного меню команд чата жителя (REG-01/02): при действующем
 * профиле chat-области (default + ru + kk) получают список без «Регистрации»,
 * при потере профиля области сбрасываются к default-меню deleteMyCommands.
 * Вызывается только после успешной доставки, вне транзакций БД.
 */
export function residentMenuSync(token: string): ChatMenuSync {
  return async (chatId, registered) => {
    const commands = registered
      ? RESIDENT_MENU_REGISTERED
      : RESIDENT_MENU_UNREGISTERED;
    const areas: { language_code?: string; commands: BotCommandItem[] }[] = [
      { commands: commands.ru },
      { language_code: "ru", commands: commands.ru },
      { language_code: "kk", commands: commands.kk },
    ];
    const scope = { type: "chat", chat_id: Number(chatId) };
    for (const area of areas) {
      await telegramApi(
        token,
        registered ? "setMyCommands" : "deleteMyCommands",
        {
          scope,
          ...(registered ? { commands: area.commands } : {}),
          ...(area.language_code
            ? { language_code: area.language_code }
            : {}),
        },
      );
    }
  };
}

function health(): Response {
  return new Response(
    JSON.stringify({
      status: "ok",
      service: "jobs",
      time: new Date().toISOString(),
    }),
    { status: 200, headers: JSON_HEADERS },
  );
}

type Stage = () => number | Promise<number>;

/** Этапы используют свои транзакции. Внешняя транзакция только удерживает
 * блокировку запуска. Ошибка одного этапа не отменяет готовую доставку. */
async function runStages(
  background: Record<string, Stage>,
  backgroundDeadline: number,
  preparation: Record<string, Stage>,
  preparationDeadline: number,
  deliver: Stage,
) {
  const failed: string[] = [];
  async function run(name: string, stage: Stage) {
    const started = Date.now();
    try {
      return await stage();
    } catch {
      failed.push(name);
      // Исключения могут содержать SQL, адреса и данные получателя.
      console.error("jobs.stage_failed", { stage: name, elapsed_ms: Date.now() - started });
      return null;
    }
  }

  let processed = 0;
  for (const [stages, deadline] of [
    [background, backgroundDeadline],
    [preparation, preparationDeadline],
  ] as const) {
    for (const [name, stage] of Object.entries(stages)) {
      if (Date.now() >= deadline) break;
      processed += (await run(name, stage)) ?? 0;
    }
  }
  const sent = await run("delivery", deliver);
  if (failed.length) {
    throw new ApiError("INTERNAL", undefined, { failed_stages: failed, processed, sent });
  }
  return { status: "ok", processed, sent };
}

// Ограниченный бюджет одного запуска; необработанные записи остаются в БД.
export async function handle(
  request: Request,
  env: EnvSource,
  deps?: RegistryDeps,
  sender?: TelegramSender,
  syncCommands?: ChatMenuSync,
): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname.endsWith("/health")) {
      return health();
    }
    if (request.method !== "POST") {
      throw new ApiError("NOT_FOUND");
    }

    const expected = env(JOBS_SECRET_ENV);
    if (expected === undefined) {
      throw new ApiError("INTERNAL", "Jobs secret не настроен в среде");
    }

    const provided = request.headers.get("x-jobs-secret");
    if (provided !== expected) {
      throw new ApiError("UNAUTHENTICATED");
    }

    const actual = deps ?? {
      // Клиент на один вызов (закрывается в finally); max: 2 ограничивает
      // параллельные тики расписания (см. комментарий в api/deps.ts).
      db: createDbClient(requireEnv(env, "SUPABASE_DB_URL"), { max: 2 }),
      audit: new SqlAuditRepo(),
    };
    const send: TelegramSender = sender ??
      ((chatId, text, bot: BotKind, replyMarkup?: unknown, editMessageId?: number) =>
        telegramSendMessage(
          requireEnv(env, botTokenEnv(bot)),
          chatId, text, replyMarkup, editMessageId,
        ));
    const residentMiniAppBot = env("RESIDENT_TELEGRAM_LINKS_ENABLED") === "true"
      ? env("TELEGRAM_BOT_USERNAME") : undefined;
    const launchUrl = env("RESIDENT_TELEGRAM_LAUNCH_URL");
    const residentMiniAppUrl = launchUrl && (
      /^https:\/\/t\.me\/[a-z0-9_]+(?:\/[a-z0-9_]+)?$/i.test(launchUrl) ||
      launchUrl === "https://osi-resident.pages.dev"
    ) ? launchUrl : undefined;
    const workerMiniAppOrigin = env("WORKER_TELEGRAM_ORIGIN");
    try {
      if (url.searchParams.get("lane") === "access-applications") {
        const result = await actual.db.transaction(async guard => {
          const [lock] = await guard.query<{ acquired: boolean }>(
            "select pg_try_advisory_xact_lock(hashtextextended('jobs:access-applications',0)) as acquired",
          );
          if (!lock?.acquired) return { status: "ok", processed: 0, sent: 0, busy: true };
          const deadline = Date.now() + 10000;
          return runStages(
            { gateReactions: () => sweepGateReactions(actual, deadline - 5000) },
            deadline - 5000,
            { outbox: () => dispatchNotices(actual, deadline - 3000, true) },
            deadline - 3000,
            () => sendNotifications(actual, send, deadline, undefined, undefined, true,
              residentMiniAppUrl, workerMiniAppOrigin, residentMiniAppBot),
          );
        });
        return new Response(JSON.stringify(result), { headers: JSON_HEADERS });
      }
      return await actual.db.transaction(async (guard) => {
        const [lock] = await guard.query<{ acquired: boolean }>(
          "select pg_try_advisory_xact_lock(814733,6) as acquired",
        );
        if (!lock?.acquired) {
          return new Response(
            JSON.stringify({ status: "ok", processed: 0, sent: 0, busy: true }),
            { headers: JSON_HEADERS },
          );
        }
        const deadline = Date.now() + 45000;
        const backgroundDeadline = deadline - 15000;
        const preparationDeadline = deadline - 10000;
        let storage: ReturnType<typeof createFileStorage>;
        const result = await runStages({
          ...(isFrankfurtDemo(env) && { demoRoles: () => expireDemoTechAdmins(actual) }),
          gateReactions: () => sweepGateReactions(actual, backgroundDeadline),
          storage: () => {
            storage = createFileStorage(env);
            return 0;
          },
          uploads: () => {
            // file_id привязан к принявшему боту. Нужны оба токена.
            const resident = env("TELEGRAM_BOT_TOKEN"), worker = env("TELEGRAM_WORKER_BOT_TOKEN");
            if (!storage || !resident || !worker) return 0;
            return processRequestUploads(actual, storage, { resident, worker }, backgroundDeadline);
          },
          emergencies: () => sweepEmergencies(actual, new Date(), backgroundDeadline),
          polls: async () => await closeDuePolls(actual, backgroundDeadline) +
            await reconcileOpenPolls(actual, backgroundDeadline),
          initiatives: () => reconcileInitiativeSupport(actual, backgroundDeadline),
          reports: async () => await captureReportKpi(actual.db, backgroundDeadline) +
            (storage ? await processReportExports(actual, storage, backgroundDeadline) : 0),
          financial: async () => await reopenFinancialObligations(actual, backgroundDeadline) +
            await sweepFinancialObligations(actual, backgroundDeadline),
          publications: () => publishScheduled(actual, backgroundDeadline),
          registrations: () => sweepRegistrations(actual, new Date(), backgroundDeadline),
          imports: () => processImportBatches(actual, backgroundDeadline),
          requests: () => sweepRequests(actual, backgroundDeadline),
          applicationReminders: () => sweepApplicationReminders(actual, backgroundDeadline),
          taskTimers: () => sweepTaskTimers(actual, new Date(), backgroundDeadline),
          schedules: async () => await enqueueSchedules(actual, new Date(), backgroundDeadline) +
            await processScheduledJobs(actual, backgroundDeadline),
          confirmations: () => sweepConfirmationTimers(actual, new Date(), backgroundDeadline),
          broadcasts: () => fanoutBroadcasts(actual, backgroundDeadline),
        }, backgroundDeadline, {
          outbox: () => dispatchNotices(actual, preparationDeadline),
          digests: () => sweepDigests(actual, new Date(), preparationDeadline),
        }, preparationDeadline, () => sendNotifications(
          actual,
          send,
          deadline,
          // Токен читается без requireEnv: без него доставка продолжается,
          // только синхронизация меню чата не выполняется.
          syncCommands ??
            (deps
              ? undefined
              : (() => {
                const token = env(botTokenEnv("resident"));
                return token ? residentMenuSync(token) : undefined;
              })()),
          storage ? {
            storage,
            send: (chatId, bot, file) => telegramSendPublicationFile(requireEnv(env, botTokenEnv(bot)), chatId, file),
          } : undefined,
          false,
          residentMiniAppUrl,
          workerMiniAppOrigin,
          residentMiniAppBot,
        ));
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: JSON_HEADERS,
        });
      });
    } finally {
      if (!deps) await actual.db.close();
    }
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return new Response(JSON.stringify(body), {
      status,
      headers: JSON_HEADERS,
    });
  }
}

if (import.meta.main) {
  Deno.serve((request: Request) =>
    handle(request, (name) => Deno.env.get(name))
  );
}
