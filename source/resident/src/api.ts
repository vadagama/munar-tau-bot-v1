import { residentCardRoute } from "../../core/src/bot/resident-card-route";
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
const params = new URLSearchParams(window.location.search);
export const linkedRoute = residentCardRoute(params.get("open") ?? params.get("target"));
let exchangeNonce: string | undefined;
let token: string | null = null;

function telegramApi(): string {
  if (!appEnv.apiUrl) throw new ApiClientError("CONFIG", "API не настроен", 0);
  return appEnv.apiUrl.replace(/\/api$/, "/resident-telegram");
}

export async function startTelegramSession() {
  exchangeNonce ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const exchange = () => requestJson<{ token: string; route: string; invitation_link?: string }>(telegramApi(), "/v1/session", {
    method: "POST", body: { init_data: telegram?.initData, exchange_nonce: exchangeNonce },
  });
  const result = await exchange().catch(error => {
    if (!(error instanceof TypeError)) throw error;
    return exchange();
  });
  token = result.token;
  return {
    route: result.route === "#/" && linkedRoute ? linkedRoute : result.route,
    invitationLink: result.invitation_link,
  };
}

export async function endTelegramSession() {
  if (token) {
    try { await requestJson(telegramApi(), "/v1/session", { method: "DELETE" }, token); }
    catch (error) { if (!(error instanceof ApiClientError) || error.status !== 401) throw error; }
    token = null;
  }
  telegram?.close();
}

let expireSession: (() => void) | undefined;

export function onSessionExpired(handler: () => void) {
  expireSession = handler;
  return () => {
    if (expireSession === handler) expireSession = undefined;
  };
}

export async function apiFetch<T>(path: string, request: ApiRequest = {}) {
  const expire = expireSession;
  try {
    // У кабинета жителя собственный экран входа, без перехода на /login админки.
    return await (miniApp ? requestJson<T>(telegramApi(), path, request, token)
      : oidcFetch<T>(path, { ...request, redirectOnUnauthorized: false }));
  } catch (error) {
    if (expire && expire === expireSession && error instanceof ApiClientError &&
        error.status === 401 && error.code !== "NO_PROFILE") {
      expireSession = undefined;
      token = null;
      expire();
    }
    throw error;
  }
}
