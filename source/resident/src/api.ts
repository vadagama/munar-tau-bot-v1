import { ApiClientError, apiFetch as oidcFetch, requestJson, type ApiRequest } from "../../admin/src/lib/api";
import { appEnv } from "../../admin/src/lib/env";

export { ApiClientError };

interface TelegramWebApp {
  initData: string;
  ready(): void;
  expand(): void;
  close(): void;
}

export const telegram = (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
export const miniApp = Boolean(telegram?.initData);
const open = new URLSearchParams(window.location.search).get("open");
const target = open?.match(/^(request|application)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i);
export const linkedRoute = target ? `#${target[1]!.toLowerCase()}s/${target[2]!.toLowerCase()}` : "";
let token: string | null = null;

function telegramApi(): string {
  if (!appEnv.apiUrl) throw new ApiClientError("CONFIG", "API не настроен", 0);
  return appEnv.apiUrl.replace(/\/api$/, "/resident-telegram");
}

export async function startTelegramSession() {
  const result = await requestJson<{ token: string; route: string }>(telegramApi(), "/v1/session", {
    method: "POST", body: { init_data: telegram?.initData },
  });
  token = result.token;
  return result.route === "#/" && linkedRoute ? linkedRoute : result.route;
}

export async function endTelegramSession() {
  if (token) {
    try { await requestJson(telegramApi(), "/v1/session", { method: "DELETE" }, token); }
    catch (error) { if (!(error instanceof ApiClientError) || error.status !== 401) throw error; }
    token = null;
  }
  telegram?.close();
}

export function apiFetch<T>(path: string, request: ApiRequest = {}) {
  return miniApp ? requestJson<T>(telegramApi(), path, request, token) : oidcFetch<T>(path, request);
}
