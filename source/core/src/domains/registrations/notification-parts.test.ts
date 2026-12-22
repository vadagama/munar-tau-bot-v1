import { describe, expect, it } from "vitest";
import {
  notificationParts,
  notifyPerson,
  notifyTelegram,
} from "./notifications.ts";
import type { DbExecutor } from "../../db/client.ts";
import { templateNotice } from "../../templates/notice.ts";

it.each([
  ["ru", "Открыть приложение", "Открыть анкету"],
  ["kk", "Қолданбаны ашу", "Сауалнаманы ашу"],
])("ставит переход в профиль и чатовый резерв для %s", async (language, appButton, chatButton) => {
  const rows: (readonly unknown[])[] = [];
  const exec: DbExecutor = {
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("select language")) return [{ language }] as T[];
      if (sql.startsWith("insert into notification")) rows.push(params);
      return [];
    },
  };
  await notifyTelegram(exec, "123", templateNotice("notices.registrations_service_review_registration_3"), "decision:1",
    "resident", undefined, { templateButton: { id: "open", command: "/status", miniAppProfileButtonId: "open_app" } });
  expect(JSON.parse(String(rows[0]?.[4]))).toEqual({ inline_keyboard: [[{ text: chatButton, callback_data: "/status" }]] });
  expect(JSON.parse(String(rows[0]?.[5]))).toEqual({ miniAppProfileButton: appButton });
});

describe("Доставка длинных инструкций", () => {
  it.each([
    "я".repeat(10000),
    "🛠️".repeat(4000),
    Array.from({ length: 30 }, (_, i) => `JOB-${i}: ${"Задание".repeat(20)}`)
      .join("\n"),
  ])("сохраняет весь текст и ограничивает каждую часть", (text) => {
    const parts = notificationParts(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 4096)).toBe(true);
    expect(parts.map((p) => p.replace(/^\[\d+\/\d+\]\n/, "")).join("")).toBe(
      text,
    );
    expect(parts.some((p) => /[\uD800-\uDBFF]$/.test(p))).toBe(false);
  });
  it("сохраняет короткие сообщения без изменений", () =>
    expect(notificationParts("Готово")).toEqual(["Готово"]));
  it("сохраняет адрес правки только для подтверждённого ответа из личного callback", async () => {
    const rows: unknown[][] = [];
    const exec: DbExecutor = { query: async <T>(_sql: string, params: readonly unknown[] = []): Promise<T[]> => {
      rows.push([...params]);
      return [];
    } };
    const confirmation = { text: "Ваш ответ: Суббота", pollAnswer: { pollId: "poll", version: 2 } };
    await notifyTelegram(exec, "123", confirmation, "update:1:reply", "resident", undefined, { callbackMessageId: 42 });
    await notifyTelegram(exec, "123", confirmation, "update:2:reply", "resident");
    await notifyTelegram(exec, "123", "Варианты ответа", "update:3:reply", "resident", undefined, { callbackMessageId: 42 });
    expect(rows.map(row => JSON.parse(String(row[5])))).toEqual([
      { pollAnswerEdit: { pollId: "poll", version: 2, messageId: 42 } }, {}, {},
    ]);
  });
  it("сохраняет полный текст в outbox и устойчивые ключи непосредственного ответа", async () => {
    const rows: readonly unknown[][] = [];
    const collected = rows as unknown[][];
    const exec: DbExecutor = {
      async query<T>(
        _sql: string,
        params: readonly unknown[] = [],
      ): Promise<T[]> {
        collected.push([...params]);
        return [];
      },
    };
    await notifyPerson(exec, "123", "А".repeat(10000), "event");
    expect(JSON.parse(String(collected[0]![0]))).toMatchObject({text:"А".repeat(10000), key:"event"});
    for (const enqueue of [notifyTelegram]) {
      collected.length = 0;
      await enqueue(exec, "123", "А".repeat(10000), "event");
      expect(collected.map((r) => r[2])).toEqual([
        "event",
        "event:part:2",
        "event:part:3",
      ]);
      expect(collected.every((r) => String(r[1]).length <= 4096)).toBe(true);
    }
  });
});
