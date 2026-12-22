import { ApiClientError, apiFetch as cabinetFetch, type ApiRequest } from "../../admin/src/lib/api";
import { appEnv } from "../../admin/src/lib/env";

export { ApiClientError };

type Lang = "ru" | "kk";
type TelegramWebApp = { initData?: string; ready?: () => void; close?: () => void };
function webApp(): TelegramWebApp | undefined {
  return (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

export const inTelegram = Boolean(webApp()?.initData) || new URLSearchParams(window.location.hash.slice(1)).has("tgWebAppData");
export const telegramSessionEnded = "resident-telegram-session-ended";
let token: string | null = null;
let exchangeNonce: string | undefined;

interface TelegramSession {
  token: string;
  profile_state: "ready" | "registration_required";
  profile_id: string | null;
  language: Lang | null;
  start_param: string | null;
  expires_at: string;
}

const sessionPath = "/v1/resident/telegram/session";

async function telegramFetch<T>(path: string, request: ApiRequest = {}): Promise<T> {
  if (!appEnv.supabaseUrl) throw new ApiClientError("CONFIG", "Кабинет жителя недоступен", 0);
  const url = new URL(`${appEnv.supabaseUrl}/functions/v1/resident-telegram${path}`);
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(key, value);
  }
  const response = await fetch(url, {
    method: request.method ?? "GET",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(request.file ? { "content-type": "application/octet-stream" }
        : request.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(request.idempotencyKey ? { "idempotency-key": request.idempotencyKey } : {}),
    },
    body: request.file ?? (request.body === undefined ? undefined : JSON.stringify(request.body)),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token) {
      token = null;
      window.dispatchEvent(new Event(telegramSessionEnded));
    }
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiClientError(error?.code ?? "INTERNAL", error?.message ?? "Не удалось выполнить запрос", response.status);
  }
  return body as T;
}

export async function startTelegramSession() {
  const app = webApp();
  app?.ready?.();
  exchangeNonce ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const session = await telegramFetch<TelegramSession>(sessionPath, {
    method: "POST",
    body: { init_data: app?.initData, exchange_nonce: exchangeNonce },
  });
  token = session.token;
  return session;
}

export async function endTelegramSession() {
  if (token) await telegramFetch(sessionPath, { method: "DELETE" });
  token = null;
}

export function closeTelegramApp() {
  webApp()?.close?.();
}

export function apiFetch<T>(path: string, request: ApiRequest = {}): Promise<T> {
  if (!inTelegram) return cabinetFetch<T>(path, request);
  if (!token) return Promise.reject(new ApiClientError("UNAUTHENTICATED", "Откройте кабинет из Telegram", 401));
  return telegramFetch<T>(path, request);
}
