import { afterEach, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch as send } from "@munar/client/api";
import { apiFetch, onSessionExpired } from "../../../resident/src/api";

vi.mock("@munar/client/api", async importOriginal => ({
  ...await importOriginal<typeof import("@munar/client/api")>(), apiFetch: vi.fn(),
}));

const path = "/v1/resident/registration";
afterEach(() => { vi.resetAllMocks(); });

it("AUTH-06: отказ сеанса при загрузке профиля и параллельном запросе возвращает ко входу один раз", async () => {
  const expire = vi.fn();
  const unsubscribe = onSessionExpired(expire);
  vi.mocked(send).mockRejectedValue(new ApiClientError("SESSION_EXPIRED", "", 401));
  await Promise.allSettled([apiFetch(path), apiFetch("/v1/resident/notifications")]);
  expect(send).toHaveBeenCalledWith(path, { redirectOnUnauthorized: false });
  expect(expire).toHaveBeenCalledTimes(1);
  unsubscribe();
});

it.each([["NO_PROFILE", 401], ["FORBIDDEN", 403], ["INTERNAL", 500], ["NETWORK", 0]] as const)(
  "AUTH-06: %s не завершает сеанс", async (code, status) => {
    const expire = vi.fn();
    const unsubscribe = onSessionExpired(expire);
    const error = new ApiClientError(code, "", status);
    vi.mocked(send).mockRejectedValueOnce(error);
    await expect(apiFetch(path)).rejects.toBe(error);
    expect(expire).not.toHaveBeenCalled();
    unsubscribe();
  },
);

it("AUTH-06: запоздалый ответ 401 не завершает новый сеанс", async () => {
  const expire = vi.fn();
  const unsubscribe = onSessionExpired(expire);
  vi.mocked(send).mockRejectedValueOnce(new ApiClientError("UNAUTHENTICATED", "", 401));
  const pending = apiFetch(path);
  unsubscribe();
  const next = vi.fn();
  const cleanup = onSessionExpired(next);
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(expire).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
  cleanup();
});
