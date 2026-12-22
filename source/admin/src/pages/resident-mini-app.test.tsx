import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@munar/client/supabase", () => ({ getSupabase: () => null }));

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("ACC-01: житель регистрирует обращение и подтверждает отчёт при следующем запуске из Telegram", async () => {
  const id = "10000000-0000-4000-8000-000000000001";
  const sdk = { initData: "resident-launch", ready: vi.fn(), expand: vi.fn() };
  vi.stubGlobal("Telegram", { WebApp: sdk });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubEnv("VITE_SUPABASE_URL", "https://edge.test");
  const actions: unknown[] = [];
  const launches: string[] = [];
  let lostLaunchBody: string | undefined;
  let stage: "home" | "submitted" | "result" | "closed" = "home";
  const creates: { body: unknown; key: string | null }[] = [];
  vi.stubGlobal("fetch", async (input: URL, options: RequestInit) => {
    const base = "/functions/v1/resident-telegram";
    expect(input.pathname.startsWith(base + "/")).toBe(true);
    const path = input.pathname.slice(base.length);
    if (path === "/v1/session") {
      expect(options.method).toBe("POST");
      const body = String(options.body);
      const { init_data, exchange_nonce } = JSON.parse(body);
      expect(exchange_nonce).toMatch(/^[a-f0-9]{64}$/);
      if (init_data === "resident-launch") {
        if (lostLaunchBody === undefined) {
          lostLaunchBody = body;
          throw new TypeError("Соединение прервано");
        }
        expect(body).toBe(lostLaunchBody);
      }
      if (launches.includes(init_data)) return Response.json({ error: { code: "SESSION_EXPIRED" } }, { status: 401 });
      launches.push(init_data);
      return Response.json({ token: "resident-session-" + launches.length, route: stage === "home" ? "#/" : "#requests/" + id }, { status: 201 });
    }
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer resident-session-" + launches.length);
    if (path === "/v1/resident/registration") return Response.json({ access: true, actions: {}, registration: null });
    if (path === "/v1/resident/notifications" || path.endsWith("/visits")) return Response.json({ items: [] });
    if (path.includes("/favorites/")) return Response.json({ favorited: false });
    if (path === "/v1/resident/premises") return Response.json({ premises: [] });
    if (path === "/v1/resident/requests" || path === "/v1/resident/access-applications") return Response.json({ items: [] });
    if (path === "/v1/requests" && options.method === "POST") {
      creates.push({ body: JSON.parse(String(options.body)), key: new Headers(options.headers).get("idempotency-key") });
      stage = "submitted";
      return Response.json({ id, number: "ТЗ-1" }, { status: 201 });
    }
    if (path === "/v1/resident/requests/" + id) return Response.json({
      id, number: "ТЗ-1", state: stage === "result" ? "awaiting_confirmation" : stage, version: stage === "closed" ? 8 : 7,
      description: "Протечка", can_act_as_author: true, created_at: "2026-12-19T05:00:00Z",
      attachments: [], messages: [], participants: [], confirmation: stage === "submitted" ? null : { version: 2, payload: { summary: "Кран заменён" } },
    });
    if (path === "/v1/requests/" + id + "/transitions" && options.method === "POST") {
      actions.push(JSON.parse(String(options.body)));
      expect(new Headers(options.headers).get("idempotency-key")).toBeTruthy();
      stage = "closed";
      return Response.json({ state: "closed", version: 8 });
    }
    throw new Error("Неожиданный запрос: " + path);
  });
  const { ResidentApp } = await import("../../../resident/src/main");
  const launch = render(<ResidentApp />);
  fireEvent.click(await screen.findByRole("link", { name: "Обращение" }));
  fireEvent.change(await screen.findByLabelText("Вид обращения"), { target: { value: "request" } });
  fireEvent.change(screen.getByLabelText("Где возникла проблема"), { target: { value: "other" } });
  fireEvent.change(screen.getByLabelText("Адрес или место"), { target: { value: "Подъезд 1" } });
  fireEvent.change(screen.getByLabelText("Описание"), { target: { value: "Протечка" } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
  expect(await screen.findByText("Протечка")).toBeInTheDocument();
  expect(creates).toEqual([{ key: expect.stringMatching(/.+/), body: {
    kind: "request", text: "Протечка", source: "web", location_text: "Подъезд 1",
  } }]);
  launch.unmount();
  history.replaceState(null, "", "/");
  stage = "result";
  sdk.initData = "resident-notification-launch";
  render(<ResidentApp />);
  expect(await screen.findByText("Кран заменён")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Подтвердить результат" }));
  expect(await screen.findByText("Закрыта")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Подтвердить результат" })).not.toBeInTheDocument();
  expect(actions).toEqual([{ action: "confirm_result", expected_version: 7, reason: "", payload: { confirmation_version: 2 } }]);
  expect(launches).toEqual(["resident-launch", "resident-notification-launch"]);
  expect(sdk.ready).toHaveBeenCalledTimes(2);
  expect(window.location.hash).toBe("#requests/" + id);
});

it("отличает обычный запуск из Telegram от запуска по приглашению", async () => {
  const sdk = { initData: "public-launch", ready: vi.fn(), expand: vi.fn() };
  vi.stubGlobal("Telegram", { WebApp: sdk });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubEnv("VITE_SUPABASE_URL", "https://edge.test");
  vi.resetModules();
  const link = "https://t.me/munar_tau_user_bot?startapp=invite_" + "a".repeat(32);
  const terms = { version: "terms-1", ru: "Условия", kk: "Шарттар" };
  let registration: { state: string; full_name: string; phone_e164: string; version: number; updated_at: string } | null = null;
  vi.stubGlobal("fetch", async (input: URL, options: RequestInit) => {
    if (input.pathname.endsWith("/v1/session")) {
      const direct = JSON.parse(String(options.body)).init_data === "invitation-launch";
      return Response.json({ token: "resident-session", route: direct ? "#accept-invite" : "#/",
        ...(direct ? { invitation_link: link } : {}) });
    }
    if (input.pathname.endsWith("/v1/resident/registration")) {
      if (options.method === "POST") {
        expect(JSON.parse(String(options.body))).toEqual({
          full_name: "Тестовый Житель", phone_e164: "+77010000000", language: "ru", consent: true, terms_version: "terms-1",
        });
        registration = {
          state: "pending_review", full_name: "Тестовый Житель", phone_e164: "+77010000000",
          version: 1, updated_at: "2026-12-19T05:00:00Z",
        };
      }
      if (options.method === "PATCH" && registration) {
        expect(JSON.parse(String(options.body))).toEqual({
          full_name: "Уточнённое имя", phone_e164: "+77010000000", language: "ru", expected_version: 1,
        });
        registration = { ...registration, full_name: "Уточнённое имя", version: 2 };
      }
      return Response.json({
        access: false, actions: { submit: !registration, edit: Boolean(registration) },
        registration, terms: registration ? null : terms,
      });
    }
    throw new Error("Неожиданный запрос: " + input.pathname);
  });
  const { ResidentApp } = await import("../../../resident/src/main");
  const launch = render(<ResidentApp />);
  expect(await screen.findByRole("heading", { name: "Подать анкету" })).toHaveFocus();
  expect(screen.queryByRole("button", { name: "Ввести ссылку-приглашение" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Отмена" }));
  fireEvent.click(await screen.findByRole("button", { name: "Подать анкету" }));
  fireEvent.change(screen.getByLabelText("Имя и фамилия"), { target: { value: "Тестовый Житель" } });
  fireEvent.change(screen.getByLabelText("Телефон"), { target: { value: "+77010000000" } });
  expect(screen.getByRole("button", { name: "Отправить на проверку" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Отправить на проверку" }));
  expect(await screen.findByRole("status")).toHaveTextContent("ОСИ проверит данные");
  expect(await screen.findByText("Анкета на проверке")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Ввести ссылку-приглашение" })).toBeNull();

  launch.unmount();
  history.replaceState(null, "", "/");
  sdk.initData = "return-after-submission";
  const repeat = render(<ResidentApp />);
  expect(await screen.findByText("Анкета на проверке")).toBeVisible();
  expect(screen.queryByLabelText("Имя и фамилия")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Исправить данные" }));
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.change(screen.getByLabelText("Имя и фамилия"), { target: { value: "Уточнённое имя" } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить на проверку" }));
  expect(await screen.findByText("Исправления отправлены в ОСИ.")).toBeVisible();
  await screen.findByRole("button", { name: "Исправить данные" });
  repeat.unmount();
  history.replaceState(null, "", "/");
  sdk.initData = "invitation-launch";
  render(<ResidentApp />);
  expect(await screen.findByRole("button", { name: "Принять приглашение" })).toBeVisible();
  expect(screen.queryByLabelText("Ссылка-приглашение из Telegram")).toBeNull();
  expect(window.location.hash).toBe("#accept-invite");
});

it("по ссылке из уведомления об одобрении открывается форма добавления помещения", async () => {
  vi.stubGlobal("Telegram", { WebApp: { initData: "approved-launch", ready: vi.fn(), expand: vi.fn() } });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubEnv("VITE_SUPABASE_URL", "https://edge.test");
  vi.resetModules();
  vi.stubGlobal("fetch", async (input: URL, options: RequestInit) => {
    if (input.pathname.endsWith("/v1/session")) {
      return Response.json({ token: "resident-session", route: "#premises/add" }, { status: 201 });
    }
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer resident-session");
    if (input.pathname.endsWith("/v1/resident/registration")) {
      return Response.json({ access: true, actions: {}, registration: null });
    }
    if (input.pathname.endsWith("/v1/resident/premises/options")) {
      return Response.json({ buildings: [], suggestions: [], terms: null });
    }
    throw new Error("Неожиданный запрос: " + input.pathname);
  });
  const { ResidentApp } = await import("../../../resident/src/main");
  render(<ResidentApp />);
  expect(await screen.findByRole("heading", { name: "Добавить помещение" })).toBeVisible();
  expect(window.location.hash).toBe("#premises/add");
});
