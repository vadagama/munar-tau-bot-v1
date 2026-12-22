import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ getSupabase: () => null }));

const gateway = "https://edge.test/functions/v1/resident-telegram";
export const sessionPath = "/v1/resident/telegram/session";
export const requestList = "/v1/resident/requests";
export const recordId = "10000000-0000-4000-8000-000000000001";
export const recordTime = "2026-12-19T05:00:00Z";

export interface Call {
  url: URL;
  path: string;
  method: string;
  headers: Headers;
  body?: unknown;
}

const unexpected: string[] = [];

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
  localStorage.removeItem("resident-lang");
  document.documentElement.lang = "";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(unexpected.splice(0)).toEqual([]);
});

export function failure(status: number, code: string, message = code) {
  return Response.json({ error: { code, message } }, { status });
}

export async function launchResident(
  route: (call: Call) => object | Response | undefined,
  options: {
    start?: string; language?: "ru" | "kk"; profile?: "ready" | "registration_required";
    url?: string;
  } = {},
) {
  vi.resetModules();
  history.replaceState(null, "", options.url ?? "/");
  const sdk = { initData: "test-launch", ready: vi.fn(), close: vi.fn() };
  vi.stubGlobal("Telegram", { WebApp: sdk });
  vi.stubEnv("VITE_SUPABASE_URL", "https://edge.test");
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: URL, request: RequestInit) => {
    expect(url.href.startsWith(gateway + "/")).toBe(true);
    const call = {
      url, path: url.pathname.slice(new URL(gateway).pathname.length),
      method: request.method ?? "GET", headers: new Headers(request.headers),
      body: typeof request.body === "string" ? JSON.parse(request.body) : request.body,
    };
    calls.push(call);
    if (call.path === sessionPath && call.method === "POST") {
      expect(call.headers.has("authorization")).toBe(false);
      expect(call.body).toEqual({ init_data: sdk.initData, exchange_nonce: expect.stringMatching(/^[a-f0-9]{64}$/) });
      const result = route(call);
      if (result instanceof Response) return result;
      return Response.json(result ?? {
        token: "test-session", profile_state: options.profile ?? "ready",
        profile_id: options.profile === "registration_required" ? null : "test-resident",
        language: options.language ?? "ru", start_param: options.start ?? null,
      });
    }
    expect(call.headers.get("authorization")).toBe("Bearer test-session");
    const result = route(call);
    if (result instanceof Response) return result;
    if (result !== undefined) return Response.json(result);
    if (call.method === "GET" && call.path === requestList) return Response.json({ items: [], next_cursor: null });
    unexpected.push(`${call.method} ${url.pathname}${url.search}`);
    return failure(500, "UNEXPECTED_TEST_REQUEST");
  });
  const { ResidentApp } = await import("../../../resident/src/main");
  return { calls, sdk, ...render(<ResidentApp />) };
}
