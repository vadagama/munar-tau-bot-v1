import { apiFetch } from "./api";
import { getSupabase } from "./supabase";
import type { MeResponse } from "./types";

export async function logout() {
  try {
    const me = await apiFetch<MeResponse>("/v1/meta/me");
    await apiFetch(`/v1/admin/sessions/${me.session.id}/revoke`, {
      method: "POST",
      body: { reason: "Выход из кабинета" },
    });
  } catch {
    // Сеанс мог истечь или API недоступен — всё равно завершаем вход.
  }
  await getSupabase()?.auth.signOut({ scope: "local" });
}
