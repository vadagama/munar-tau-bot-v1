import { createClient } from "@supabase/supabase-js";
import { signInWithTelegram } from "../../admin/src/lib/telegram-auth";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
export const supabase = configured
  ? createClient(url, key, {
    auth: { storageKey: "munar-worker-auth", flowType: "pkce" },
  })
  : null;
export const login = () => supabase ? signInWithTelegram(supabase) : null;

type WebApp = {
  initData?: string;
  ready(): void;
  expand(): void;
  close(): void;
};
export const telegram = (window as Window & { Telegram?: { WebApp?: WebApp } })
  .Telegram?.WebApp;
export const inTelegram = Boolean(telegram?.initData);
let miniToken: string | undefined;
let nonce: string | undefined;
const pendingKeys = new Map<string, string>();

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: object | File; signal?: AbortSignal } = {},
) {
  const method = options.method ?? "GET";
  const body = options.body;
  const file = body instanceof File;
  const payload = file ? body : body ? JSON.stringify(body) : undefined;
  const isExchange = path === "/v1/worker/telegram/session" &&
    method === "POST";
  const token = isExchange
    ? undefined
    : inTelegram
    ? miniToken
    : (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!configured || (!token && !isExchange)) {
    throw new ApiError(401, "Требуется вход");
  }
  const headers: Record<string, string> = {};
  if (token) headers.authorization = "Bearer " + token;
  if (payload) {
    headers["content-type"] = file
      ? "application/octet-stream"
      : "application/json";
  }
  const intent = method === "POST" && typeof payload === "string" && !isExchange
    ? path + payload
    : undefined;
  if (intent) {
    const requestKey = pendingKeys.get(intent) ?? crypto.randomUUID();
    pendingKeys.set(intent, requestKey);
    headers["idempotency-key"] = requestKey;
  }
  const response = await fetch(
    url.replace(/\/$/, "") + "/functions/v1/worker-telegram" + path,
    { method, headers, body: payload, signal: options.signal },
  );
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status < 500 && intent) pendingKeys.delete(intent);
    throw new ApiError(
      response.status,
      value?.error?.message ?? "Не удалось выполнить запрос",
      value?.error?.code,
    );
  }
  if (intent) pendingKeys.delete(intent);
  return value as T;
}

export async function startTelegram() {
  telegram?.ready();
  telegram?.expand();
  nonce ??= Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
  const session = await api<{ token: string; start_param: string | null }>(
    "/v1/worker/telegram/session",
    {
      method: "POST",
      body: { init_data: telegram?.initData, exchange_nonce: nonce },
    },
  );
  miniToken = session.token;
  return session.start_param;
}

export async function logout() {
  if (inTelegram) {
    if (miniToken) {
      await api("/v1/worker/telegram/session", { method: "DELETE" });
    }
    miniToken = undefined;
  } else {
    const result = await supabase?.auth.signOut({ scope: "local" });
    if (result?.error) throw result.error;
  }
  pendingKeys.clear();
}
