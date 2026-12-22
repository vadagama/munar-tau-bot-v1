// Регрессия инцидента 17.10.2026: команда без номера уводила апдейт в 500
// (postgres.js UNDEFINED_VALUE), Telegram зацикливал повторную доставку,
// очередь обновлений блокировалась — «бот не выполняет команды».
// Проверки: валидация номера в find(), пометка bot_inbound.status='error'
// для неожиданных ошибок сценария (LLD-02), идемпотентность повторной доставки.
import { expect, it } from "vitest";
import { handle } from "../../../functions/bot-webhook/index.ts";
import { describeWithDb } from "./with-db.ts";
import { SEED } from "./helpers.ts";
import { SqlAuditRepo } from "../../src/domains/audit/repo.ts";
import { processInbound } from "../../src/bot/inbound.ts";
import { requestStep } from "../../src/bot/requests.ts";
import type { DbClient, DbExecutor } from "../../src/db/client.ts";
import type { RegistryDeps } from "../../src/domains/registry/service.ts";

const EXECUTOR = String(SEED.testExecutorTelegramId);

function privateUpdate(updateId: number, telegramId: number, text: string) {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      from: { id: telegramId, is_bot: false, first_name: "Тест" },
      chat: { id: telegramId, type: "private" },
      date: Math.floor(Date.now() / 1000),
      text,
    },
  };
}

/** Обёртка, подменяющая один запрос внутри транзакции на бросок. */
function depsWithPoisonedDialogSelect(db: DbClient): RegistryDeps {
  return {
    audit: new SqlAuditRepo(),
    db: {
      ...db,
      transaction: <T>(fn: (exec: DbExecutor) => Promise<T>): Promise<T> =>
        db.transaction((exec) =>
          fn({
            query: (text, params) =>
              typeof text === "string" &&
                text.includes("select state from bot_dialog")
                ? Promise.reject(new Error("имитация сбоя сценария"))
                : exec.query(text as string, params),
          }),
        ),
    },
  };
}

describeWithDb("бот: ошибка сценария не блокирует очередь обновлений", (getDb) => {
  it("команда без номера отвечает подсказкой вместо 500 (postgres.js UNDEFINED_VALUE)", async () => {
    const deps: RegistryDeps = { db: getDb(), audit: new SqlAuditRepo() };
    for (const command of ["/request", "/say", "/rate"]) {
      await expect(requestStep(deps, EXECUTOR, command)).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
        message: expect.stringContaining("Укажите номер обращения"),
      });
    }
  });

  it("энд-то-энд: /request без номера обрабатывается с вежливым ответом, status='processed'", async () => {
    const db = getDb();
    const deps: RegistryDeps = { db, audit: new SqlAuditRepo() };
    const updateId = 910000000001;
    await expect(
      processInbound(deps, privateUpdate(updateId, SEED.testExecutorTelegramId, "/request")),
    ).resolves.toBe(true);
    const [row] = await db.query<{ status: string; error: string | null }>(
      "select status,error from bot_inbound where update_id=$1",
      [updateId],
    );
    expect(row!.status).toBe("processed");
    expect(row!.error).toBeNull();
    const [reply] = await db.query<{ text: string; channel: string }>(
      "select text,channel from notification where dedup_key=$1",
      [`telegram:resident:${updateId}:reply`],
    );
    expect(reply!.text).toContain("Укажите номер обращения");
    // тестовая персона — канал simulator, наружу не отправляется
    expect(reply!.channel).toBe("simulator");
  });

  it("после сбоя webhook сохраняет ошибку, успешный повтор создаёт один ответ", async () => {
    const db = getDb();
    const updateId = 910000000002;
    const update = privateUpdate(updateId, SEED.testExecutorTelegramId, "/help");
    const failed = await handle(new Request("https://example.invalid/bot-webhook/resident", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "stub" },
      body: JSON.stringify(update),
    }), name => name === "TELEGRAM_WEBHOOK_SECRET" ? "stub" : undefined, depsWithPoisonedDialogSelect(db));
    expect(failed.status).toBe(500);
    const status = async () => (await db.query<{ status: string; error: string | null }>(
      "select status,error from bot_inbound where bot='resident' and update_id=$1", [updateId],
    ))[0];
    const replies = () => db.query(
      "select id from notification where dedup_key=$1", [`telegram:resident:${updateId}:reply`],
    );
    expect(await status()).toMatchObject({ status: "error", error: expect.stringContaining("имитация сбоя сценария") });
    expect(await replies()).toHaveLength(0);
    const deps = { db, audit: new SqlAuditRepo() };
    expect(await processInbound(deps, update)).toBe(true);
    expect(await processInbound(deps, update)).toBe(false);
    expect(await status()).toMatchObject({ status: "processed", error: null });
    expect(await replies()).toHaveLength(1);
  });
});
