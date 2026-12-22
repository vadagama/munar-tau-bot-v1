// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { WorkerApp } from "./src/main";

const sdk = vi.hoisted(() => {
  const sdk = { initData: "worker-launch", ready: vi.fn(), expand: vi.fn() };
  vi.stubGlobal("Telegram", { WebApp: sdk });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubEnv("VITE_SUPABASE_URL", "https://edge.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "fixture");
  return sdk;
});

vi.mock("@supabase/supabase-js", () => ({ createClient: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it("ACC-01: ссылка в Telegram открывает назначенное задание, исполнитель принимает его и сдаёт отчёт", async () => {
  const id = "10000000-0000-4000-8000-000000000002";
  const endpoint = "/functions/v1/worker-telegram";
  const taskPath = "/v1/tasks/" + id;
  let state = "awaiting_acceptance";
  let version = 3;
  const operations: { path: string; key: string | null; body: Record<string, unknown> }[] = [];
  const send = vi.fn(async (input: string, options: RequestInit) => {
    const path = new URL(input).pathname;
    expect(path.startsWith(endpoint + "/")).toBe(true);
    const route = path.slice(endpoint.length);
    const headers = new Headers(options.headers);
    if (route === "/v1/worker/telegram/session") {
      expect(JSON.parse(String(options.body))).toMatchObject({ init_data: sdk.initData, exchange_nonce: expect.any(String) });
      return Response.json({ token: "worker-session", start_param: "task_" + id });
    }
    expect(headers.get("authorization")).toBe("Bearer worker-session");
    if (route === "/v1/meta/me") return Response.json({
      person: { id: "staff", full_name: "Дежурный" }, profile: { id: "worker", language: "ru" },
      effective_roles: ["executor"], assigned_roles: ["executor"],
    });
    if (route === "/v1/worker/notices") return Response.json({ items: [] });
    if (route === taskPath) return Response.json({
      id, number: "ТЗД-1", version, state, title: "Ремонт крана", instruction: "Устранить течь", can_execute: true,
    });
    if (options.method === "POST" && [taskPath + "/transitions", taskPath + "/reports"].includes(route)) {
      const body = JSON.parse(String(options.body));
      operations.push({ path: route, key: headers.get("idempotency-key"), body });
      version++;
      state = body.action === "accept" ? "accepted" : body.action === "start" ? "in_progress" : "on_review";
      return Response.json({ id, state, version });
    }
    throw new Error("Неожиданный запрос: " + route);
  });
  vi.stubGlobal("fetch", send);
  render(<WorkerApp />);
  fireEvent.click(await screen.findByRole("button", { name: "Принять задание" }));
  fireEvent.click(await screen.findByRole("button", { name: "Начать работу" }));
  fireEvent.click(await screen.findByRole("button", { name: "Отправить отчёт" }));
  fireEvent.change(screen.getByLabelText("Что сделано"), { target: { value: "Кран заменён" } });
  fireEvent.change(screen.getByLabelText("Время выполнения (Алматы)"), { target: { value: "2026-12-19T10:30" } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить отчёт" }));
  await waitFor(() => expect(screen.getAllByText("На проверке").length).toBeGreaterThan(0));
  expect(operations.map(op => [op.path, op.body])).toEqual([
    [taskPath + "/transitions", { action: "accept", version: 3 }],
    [taskPath + "/transitions", { action: "start", version: 4 }],
    [taskPath + "/reports", expect.objectContaining({ version: 5, performed_work: "Кран заменён", limitations: "", evidence: [], result: "Кран заменён", performed_at: "2026-12-19T10:30:00+05:00" })],
  ]);
  expect(operations.every(op => Boolean(op.key))).toBe(true);
  expect(new Set(operations.map(op => op.key)).size).toBe(3);
  expect(sdk.ready).toHaveBeenCalledOnce();
});
