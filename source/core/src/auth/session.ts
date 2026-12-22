// Политика сеансов AUTH-06 (LLD-03 §1, LLD-02 §13): сеанс ≤ 12 часов от старта,
// 30 минут бездействия по серверному времени.

import { SESSION_IDLE_LIMIT_MS, SESSION_TOTAL_LIMIT_MS } from "../pdp/actor.ts";

/** Запись access_session (LLD-02 §13). */
export interface AccessSessionRecord {
  id: string;
  profileId: string;
  startedAt: string;
  lastActivityAt: string;
  lastActivityKind: string;
  revokedAt: string | null;
  /** Причина отзыва (не заполняется проверкой пределов — там известна причина). */
  revokedReason?: string | null;
}

export type SessionCheck = { ok: true } | { ok: false; reason: string };

/** Проверка пределов сеанса на момент now. Чистая функция — тесты таблицей. */
export function checkSessionLimits(session: Pick<AccessSessionRecord, "startedAt" | "lastActivityAt" | "revokedAt">, now: Date): SessionCheck {
  if (session.revokedAt !== null) {
    return { ok: false, reason: "Сеанс завершён (отзыв)" };
  }
  const startedAt = new Date(session.startedAt).getTime();
  if (now.getTime() - startedAt > SESSION_TOTAL_LIMIT_MS) {
    return { ok: false, reason: "Сеанс превысил 12 часов (AUTH-06)" };
  }
  const lastActivityAt = new Date(session.lastActivityAt).getTime();
  if (now.getTime() - lastActivityAt >= SESSION_IDLE_LIMIT_MS) {
    return { ok: false, reason: `Сеанс завершён после ${SESSION_IDLE_LIMIT_MS / 60_000} минут бездействия (AUTH-06)` };
  }
  return { ok: true };
}

export const SESSION_ACTIVITY_PATH = "/v1/meta/session";

/** Проверка сеанса и отдельная отметка действия пользователя. */
export function isSessionActivityRoute(method: string, path: string): boolean {
  return path === SESSION_ACTIVITY_PATH && (method === "GET" || method === "POST");
}
