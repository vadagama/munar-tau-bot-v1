// Telegram OIDC — изолированный вызов (ADR-001, план VS-1: риск R3 — точная
// форма custom-провайдера проверяется при настройке среды self-hosted Auth).
// Только этот модуль знает, как вызывается вход через Telegram.

import type { SupabaseClient } from "@supabase/supabase-js";

export async function signInWithTelegram(
  supabase: SupabaseClient,
): Promise<{ ok: boolean; error?: string }> {
  const scheme = import.meta.env.VITE_NATIVE_SCHEME as string | undefined;
  const nativeReturn = import.meta.env.VITE_ANDROID_RETURN_URL || (scheme + "://auth/callback");
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "custom:telegram",
    options: {
      // Возврат в кабинет после аутентификации (Cloudflare Pages, ADR-002).
      redirectTo: scheme ? nativeReturn : window.location.origin,
      skipBrowserRedirect: Boolean(scheme),
    },
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  if (scheme && data.url) {
    try {
      const { Call } = await import("@wailsio/runtime");
      await Call.ByName("munartau.local/client/shell.Login.Open", data.url);
    } catch {
      return { ok: false, error: "Не удалось открыть браузер для входа через Telegram" };
    }
  }
  // Браузер уходит на Supabase Auth → Telegram; сюда возвращается после входа.
  return { ok: true };
}
