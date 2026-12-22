import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSessionActivity } from "@munar/client/use-session-activity";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("ожидание, возврат на вкладку и программное событие проверяют сеанс без отметки активности", async () => {
  vi.useFakeTimers();
  const request = vi.fn(async (_method: string) => {});
  const { unmount } = renderHook(() => useSessionActivity(true, request));

  await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("pointerdown"));
  expect(request).toHaveBeenCalledTimes(61);
  expect(request.mock.calls.every(([method]) => method === "GET")).toBe(true);

  unmount();
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(request).toHaveBeenCalledTimes(61);
});

it("действие пользователя продлевает сеанс, повтор клавиши и скрытая вкладка не учитываются", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const listener = vi.spyOn(window, "addEventListener");
  const request = vi.fn(async (_method: string) => {});
  renderHook(() => useSessionActivity(true, request));
  // jsdom помечает dispatchEvent как программный. Передаём подписчику поля
  // доверенного браузерного события напрямую.
  const interact = listener.mock.calls.find(([name]) => name === "pointerdown")?.[1] as EventListener;
  interact({ type: "pointerdown", isTrusted: true } as Event);
  interact({ type: "keydown", isTrusted: true, repeat: true } as KeyboardEvent);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(request.mock.calls).toEqual([["POST"]]);
  hidden.mockReturnValue(true);
  interact({ type: "pointerdown", isTrusted: true } as Event);
  expect(request.mock.calls).toEqual([["POST"]]);
  hidden.mockReturnValue(false);
  interact({ type: "wheel", isTrusted: true } as Event);
  expect(request.mock.calls).toEqual([["POST"], ["POST"]]);
});

it("отложенная отметка до сна компьютера не становится новой активностью", () => {
  vi.useFakeTimers();
  const listener = vi.spyOn(window, "addEventListener");
  const timeout = vi.spyOn(window, "setTimeout");
  const request = vi.fn(async (_method: string) => {});
  renderHook(() => useSessionActivity(true, request));
  const interact = listener.mock.calls.find(([name]) => name === "pointerdown")?.[1] as EventListener;
  const click = { type: "pointerdown", isTrusted: true } as Event;
  interact(click);
  interact(click);

  const report = timeout.mock.calls.find(([, delay]) => delay === 10_000)?.[0] as () => void;
  vi.setSystemTime(Date.now() + 20 * 60_000);
  report();
  expect(request.mock.calls).toEqual([["POST"]]);
});
