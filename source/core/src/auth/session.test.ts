// Тесты политики сеансов AUTH-06.

import { describe, expect, it } from "vitest";

import { checkSessionLimits, isSessionActivityRoute, type AccessSessionRecord } from "./session.ts";

const session = (overrides: Partial<AccessSessionRecord> = {}): AccessSessionRecord => ({
  id: "s-1",
  profileId: "pr-1",
  startedAt: "2026-10-16T08:00:00Z",
  lastActivityAt: "2026-10-16T08:00:00Z",
  lastActivityKind: "start",
  revokedAt: null,
  ...overrides,
});

const NOW = new Date("2026-10-16T09:00:00Z"); // час после старта

describe("checkSessionLimits", () => {
  it("свежий сеанс проходит", () => {
    const fresh = session({ lastActivityAt: "2026-10-16T08:59:00Z" });
    expect(checkSessionLimits(fresh, NOW)).toEqual({ ok: true });
  });

  it("сеанс завершается на границе 30 минут бездействия", () => {
    const idle = session({ lastActivityAt: "2026-10-16T08:30:00Z" });
    const result = checkSessionLimits(idle, NOW);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.reason).toContain("30 минут бездействия");
  });

  it("до границы 30 минут сеанс действует", () => {
    const idle = session({ lastActivityAt: "2026-10-16T08:30:00Z" });
    expect(checkSessionLimits(idle, new Date("2026-10-16T08:59:59.999Z"))).toEqual({ ok: true });
  });

  it("сеанс длиннее 12 часов отклоняется даже с активностью", () => {
    const long = session({
      startedAt: "2026-10-15T20:00:00Z",
      lastActivityAt: "2026-10-16T08:59:00Z",
    });
    const result = checkSessionLimits(long, new Date("2026-10-16T08:01:00Z"));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.reason).toContain("12 часов");
  });

  it("отозванный сеанс отклоняется с причиной отзыва", () => {
    const revoked = session({ revokedAt: "2026-10-16T08:30:00Z" });
    expect(checkSessionLimits(revoked, NOW)).toMatchObject({ ok: false });
  });
});

describe("маршрут проверки и отметки активности сеанса", () => {
  it.each([
    ["GET", "/v1/meta/me", false],
    ["GET", "/v1/meta/health", false],
    ["GET", "/v1/meta/dictionary", false],
    ["GET", "/v1/audit", false],
    ["POST", "/v1/admin/assignments", false],
    ["GET", "/v1/admin/sessions", false],
    ["POST", "/v1/meta/me", false],
    ["GET", "/v1/meta/session", true],
    ["POST", "/v1/meta/session", true],
    ["DELETE", "/v1/meta/session", false],
  ] as const)("%s %s → %p", (method, path, expected) => {
    expect(isSessionActivityRoute(method, path)).toBe(expected);
  });
});
