import { expect, test, vi } from "vitest";
import type { DbExecutor } from "../../db/client.ts";
import { B1, B2, makeTestActor } from "../../testing/actors.ts";
import { WORKER_MINI_APP_ORIGIN, workerCardNotice } from "./worker-mini-app.ts";

const id = "10000000-0000-4000-8000-000000000001";
const at = new Date("2026-12-14T10:21:00Z");
const origin = WORKER_MINI_APP_ORIGIN;
const templates = new Map();

test("уведомление о заявке содержит текущий статус, исполнителя и единственную кнопку Mini App", async () => {
  const exec: DbExecutor = {
    query: async <T>() => [{ state: "new", assignee_name: "Аида <А>" }] as T[],
  };
  const notice = await workerCardNotice(
    exec,
    makeTestActor("executor", []),
    templates,
    origin,
    { application: id, task: id },
    at,
    "Новая заявка ЗА-26-00009",
  );
  expect(notice).toEqual({
    text:
      "Новая заявка ЗА-26-00009\n\nДата события: 14.12.2026 15:21\nИсполнители: Аида &lt;А&gt;\nТекущий статус: Новая",
    markup: {
      inline_keyboard: [[{
        text: "Открыть в приложении",
        web_app: { url: `${origin}/?target=application_${id}` },
      }]],
    },
  });
});

test("задание без исполнителя получает контекст и кнопку на языке профиля", async () => {
  const actor = makeTestActor("deputy", [B1]);
  const exec: DbExecutor = {
    query: async <T>() => [{ state: "on_review", assignee_name: null }] as T[],
  };
  const notice = await workerCardNotice(
    exec,
    { ...actor, profile: { ...actor.profile, language: "kk" } },
    templates,
    origin,
    { task: id, request: id },
    at,
    "Есеп жіберілді",
  );
  expect(notice?.text).toContain(
    "Орындаушылар: Тағайындалмаған\nАғымдағы күйі: Тексеруде",
  );
  expect(notice?.markup.inline_keyboard).toEqual([[{
    text: "Қолданбада ашу",
    web_app: { url: `${origin}/?target=task_${id}` },
  }]]);
});

test("исполнители обращения доступны только управляющему в области обращения", async () => {
  const query = vi.fn(async (sql: string) =>
    sql.includes("from task")
      ? [{ full_name: "Айдана" }, { full_name: "Руслан" }]
      : [{ state: "reviewing", building_id: B1, is_test: false }]
  );
  const exec: DbExecutor = {
    query: async <T>(sql: string) => await query(sql) as T[],
  };
  const denied = await workerCardNotice(
    exec,
    makeTestActor("deputy", [B2]),
    templates,
    origin,
    { request: id },
    at,
    "Обращение",
  );
  expect(denied).toBeNull();
  expect(query).toHaveBeenCalledTimes(1);
  const allowed = await workerCardNotice(
    exec,
    makeTestActor("deputy", [B1]),
    templates,
    origin,
    { request: id },
    at,
    "Обращение",
  );
  expect(allowed?.text).toContain(
    "Исполнители: Айдана, Руслан\nТекущий статус: На рассмотрении",
  );
  expect(allowed?.markup.inline_keyboard[0]?.[0]?.web_app.url).toBe(
    `${origin}/?target=request_${id}`,
  );
});
