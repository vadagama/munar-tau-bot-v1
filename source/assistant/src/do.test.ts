import { afterEach, expect, it, vi } from "vitest";
import { AssistantDO, type AssistantEnv } from "./do.ts";
import type { PiRuntimeDeps } from "./pi-runtime.ts";

// Перехватываем транспорт на границе Pi, без SQLite, сети и вызовов модели.
let runtime: PiRuntimeDeps;
vi.mock("agents/lifecycle", () => ({ Lifecycle: { install: () => ({ use: vi.fn() }) } }));
vi.mock("./pi-runtime.ts", () => ({
  PiChatRuntime: class {
    constructor(deps: PiRuntimeDeps) {
      runtime = deps;
    }
  },
}));

const secret = "ab".repeat(32);
const usageSecret = "ef".repeat(32);
const token = { api_key: "test-provider", model_id: null, base_url: null, provider: "deepseek" };

function setup(runtimeSecret?: string, url = "https://api.example/") {
  const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json(token));
  vi.stubGlobal("fetch", send);
  new AssistantDO({ id: { name: "assistant:profile:1" } } as DurableObjectState, {
    ASSISTANT: {} as AssistantEnv["ASSISTANT"],
    SUPABASE_URL: url,
    X_ASSISTANT_SECRET: usageSecret,
    ASSISTANT_RUNTIME_SECRET: runtimeSecret,
  });
  return send;
}

afterEach(() => vi.unstubAllGlobals());

it("только запрос ключа отправляет подтверждение Worker вместе с JWT и запрещает редиректы", async () => {
  const send = setup(secret);
  expect(await runtime.fetchRuntimeToken("test-jwt")).toEqual(token);
  expect(send).toHaveBeenCalledWith("https://api.example/functions/v1/api/v1/assistant/runtime-token", {
    method: "POST",
    headers: { authorization: "Bearer test-jwt", "x-assistant-runtime-secret": secret },
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
  await runtime.fetchApi("/v1/meta/me", "test-jwt");
  expect(send.mock.calls[1]?.[1].headers).toEqual({ authorization: "Bearer test-jwt" });
});

it.each([undefined, "", " ", "short", "z".repeat(64), usageSecret])("без отдельного секрета запрос ключа не уходит (%#)", async (value) => {
  const send = setup(value);
  expect(await runtime.fetchRuntimeToken("test-jwt")).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it("не передаёт секрет по HTTP", async () => {
  const send = setup(secret, "http://api.example");
  expect(await runtime.fetchRuntimeToken("test-jwt")).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it("при отказе API не повторяет запрос с одним JWT", async () => {
  const send = setup(secret);
  send.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect(await runtime.fetchRuntimeToken("test-jwt")).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
});
