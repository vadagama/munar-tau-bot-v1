// Публичные переменные среды кабинета (ADR-002): только publishable-значения,
// допустимые в браузере и статической сборке. Без env кабинет работает в
// режиме заглушки (VS-0) — вход заблокирован, сообщение о настройке.

interface AppEnv {
  /** Адрес Supabase (проекта или self-hosted инстанса). */
  readonly supabaseUrl: string | null;
  /** Publishable key Supabase (не секрет — см. AGENTS.md, границы). */
  readonly supabaseKey: string | null;
  /** Базовый адрес функции api: {supabaseUrl}/functions/v1/api. */
  readonly apiUrl: string | null;
  /** Среда настроена — вход доступен. */
  readonly configured: boolean;
  /** Регион функций рядом с БД; null — автоматический выбор / self-hosted. */
  readonly functionRegion: string | null;
  /** Адрес Worker ассистента (wss://…), null — панель не подключается. */
  readonly assistantWsUrl: string | null;
}

const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const rawAssistantWs = import.meta.env.VITE_ASSISTANT_WS_URL as string | undefined;
export const isAndroidStaff = import.meta.env.VITE_NATIVE_SCHEME === "kz.munartau.staff" &&
  !!import.meta.env.VITE_ANDROID_RETURN_URL;

const supabaseUrl = rawUrl?.trim() ? rawUrl.trim().replace(/\/$/, "") : null;
const supabaseKey = rawKey?.trim() ? rawKey.trim() : null;

// Только wss:// (защищённый) или ws:// для локальной отладки; путь /ws дописывает хук.
const assistantWsUrl = (() => {
  const value = rawAssistantWs?.trim() ?? "";
  if (!value) return null;
  if (!/^wss?:\/\//.test(value)) return null;
  return value.replace(/\/$/, "");
})();

// При локальной разработке проксируем REST через Vite. Облачный URL Auth
// сохраняет ключ хранилища supabase-js и уже открытый сеанс браузера.
const apiOrigin = import.meta.env.VITE_LOCAL_API_PROXY === "true" ? window.location.origin : supabaseUrl;

export const appEnv: AppEnv = {
  supabaseUrl,
  supabaseKey,
  apiUrl: supabaseUrl !== null ? `${apiOrigin}/functions/v1/api` : null,
  functionRegion: (import.meta.env.VITE_SUPABASE_FUNCTION_REGION as string | undefined)?.trim() || null,
  assistantWsUrl,
  configured: supabaseUrl !== null && supabaseKey !== null,
};
