import { afterEach, expect, it, vi } from "vitest";
import type { LifecycleJobContext } from "agents/lifecycle";
import { AssistantDO, type AssistantEnv } from "./do.ts";
import { PiChatRuntime } from "./pi-runtime.ts";

const platform = vi.hoisted(() => ({
  messages: vi.fn(), pending: vi.fn(), submit: vi.fn(), wait: vi.fn(), dispose: vi.fn(), disableAlarms: vi.fn(),
}));
vi.mock("agents/harness/pi", () => ({
  PiHarness: class {
    messages = platform.messages;
    pending = platform.pending;
    submit = platform.submit;
    wait = platform.wait;
    dispose = platform.dispose;
  },
}));
vi.mock("agents/lifecycle", () => ({
  Lifecycle: { install: () => ({ use: () => ({ disableAlarms: platform.disableAlarms }) }) },
}));

afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

it("после переподключения Pi восстанавливает текст и источники, а расход относится к принятому запросу", async () => {
  const deps = {
    ctx: {} as DurableObjectState, getAccessToken: () => undefined, fetchRuntimeToken: vi.fn(), fetchApi: vi.fn(),
  };
  const runtime = new PiChatRuntime(deps);
  const previousReply = { id: 1, kind: "pi.assistant", model: [{ role: "assistant", content: "Предыдущий ответ",
    usage: { input: 90, cacheRead: 0, cacheWrite: 0, output: 30 } }] };
  const entries = [
    previousReply,
    { id: 2, kind: "pi.user", model: [{ role: "user", content: "Что с обращением?" }] },
    { id: 3, kind: "pi.tool-result", model: [{ role: "toolResult", content: JSON.stringify({ label: "Обращение 12", href: "/requests/12" }) }] },
    { id: 4, kind: "pi.assistant", model: [{ role: "assistant", content: [{ type: "text", text: "Закрыто" }],
      usage: { input: 10, cacheRead: 2, cacheWrite: 1, output: 5 } }] },
  ];
  platform.messages.mockResolvedValueOnce([previousReply]).mockResolvedValue(entries);
  platform.submit.mockResolvedValueOnce({ accepted: true }).mockResolvedValueOnce({ accepted: false });
  platform.pending.mockResolvedValue([{ operationId: "op", status: "parked" }]);
  platform.wait.mockResolvedValue({ status: "done", text: "Закрыто" });
  expect(await runtime.submit({ messageId: "op", text: "Что с обращением?" })).toEqual({ accepted: true });
  expect(await runtime.submit({ messageId: "op", text: "Что с обращением?" })).toEqual({ accepted: false });
  expect(platform.submit).toHaveBeenCalledWith("Что с обращением?", { operationId: "op" });
  expect(await runtime.pending()).toEqual([{ messageId: "op", status: "parked" }]);
  const sources = [{ title: "Обращение 12", href: "/requests/12" }];
  expect(await new PiChatRuntime(deps).transcript()).toEqual([
    { messageId: "1", role: "assistant", text: "Предыдущий ответ", status: "done" },
    { messageId: "2", role: "user", text: "Что с обращением?", status: "done" },
    { messageId: "4", role: "assistant", text: "Закрыто", status: "done", sources },
  ]);
  expect(await runtime.wait("op")).toMatchObject({
    status: "done", text: "Закрыто", sources, usage: { promptTokens: 13, completionTokens: 5 },
  });
});

it("Durable Object перепланирует очистку активной эпохи и однократно удаляет историю старой", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const tasks: Promise<void>[] = [], order: string[] = [];
  const close = vi.fn(() => order.push("close"));
  platform.disableAlarms.mockImplementation(() => order.push("alarms"));
  platform.dispose.mockImplementation(() => order.push("dispose"));
  const ctx = {
    id: { name: "assistant:profile:" + Math.floor(Date.now() / 86400000) },
    storage: { deleteAll: () => order.push("delete") }, getWebSockets: () => [{ close }],
    waitUntil: (promise: Promise<void>) => tasks.push(promise),
  } as unknown as DurableObjectState;
  const host = new AssistantDO(ctx, { ASSISTANT_RETENTION_DAYS: "2" } as AssistantEnv);
  const job = { job: { fn: "teardownEpoch" } } as LifecycleJobContext;
  expect(await host.onJob(job)).toEqual({ rescheduleAt: Date.parse("2026-10-23T00:00:00Z") });
  expect(order).toEqual([]);
  vi.setSystemTime(new Date("2026-10-23T00:00:01Z"));
  await host.onJob(job);
  await host.onJob(job);
  await Promise.all(tasks);
  expect(order).toEqual(["alarms", "dispose", "delete", "close"]);
  expect(close).toHaveBeenCalledWith(1008, "assistant history expired");
});
