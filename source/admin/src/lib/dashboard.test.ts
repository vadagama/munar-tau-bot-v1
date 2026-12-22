import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { analyticsLink, moveWidget, parseDashboardPreferences, useDashboardResource } from "./dashboard";
import { PAGE_REFRESH_EVENT } from "@munar/client/use-page-refresh";

vi.mock("@munar/client/api", async importOriginal => ({
  ...await importOriginal<typeof import("@munar/client/api")>(),
  apiFetch: vi.fn(),
}));
const actor = vi.hoisted(() => ({ session: "session-1" }));
vi.mock("./identity", () => ({
  useCabinetIdentity: () => ({
    identity: { me: { profile: { id: "profile" }, person: { id: "person", is_test: false }, session: { id: actor.session } } },
    roles: [],
  }),
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.restoreAllMocks(); actor.session = "session-1"; });

it("reuses a fresh response after reopening the dashboard and fetches again on deliberate refresh or a new session", async () => {
  actor.session = "reopened";
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.mocked(apiFetch).mockResolvedValueOnce("first").mockResolvedValueOnce("refreshed").mockResolvedValueOnce("new session");
  const mount = () => renderHook(() => useDashboardResource<string>("/v1/dashboard"));
  const first = mount();
  await waitFor(() => expect(first.result.current.data).toBe("first"));
  first.unmount();
  const reopened = mount();
  await waitFor(() => expect(reopened.result.current.data).toBe("first"));
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(apiFetch).toHaveBeenCalledTimes(1);
  await act(async () => window.dispatchEvent(new Event(PAGE_REFRESH_EVENT)));
  expect(reopened.result.current.data).toBe("refreshed");
  actor.session = "new-session";
  reopened.rerender();
  await waitFor(() => expect(reopened.result.current.data).toBe("new session"));
  expect(apiFetch).toHaveBeenCalledTimes(3);
});

it("shares concurrent reads and retains loaded widgets during a rate limit", async () => {
  const dashboard = { widgets: [] };
  vi.mocked(apiFetch).mockResolvedValueOnce(dashboard);
  const { result } = renderHook(() => [
    useDashboardResource<typeof dashboard>("/v1/dashboard"),
    useDashboardResource<typeof dashboard>("/v1/dashboard"),
  ] as const);
  await waitFor(() => expect(result.current.map(resource => resource.data)).toEqual([dashboard, dashboard]));
  expect(apiFetch).toHaveBeenCalledTimes(1);

  vi.mocked(apiFetch).mockRejectedValueOnce(new ApiClientError("RATE_LIMITED", "Превышен лимит запросов", 429));
  await act(async () => { await Promise.all(result.current.map(resource => resource.reload())); });
  expect(result.current.map(resource => resource.data)).toEqual([dashboard, dashboard]);
  expect(result.current[0].error).toBe("Превышен лимит запросов");
  expect(apiFetch).toHaveBeenCalledTimes(2);

  vi.mocked(apiFetch).mockResolvedValueOnce(dashboard);
  await act(async () => { await Promise.all(result.current.map(resource => resource.reload())); });
  expect(result.current.map(resource => resource.error)).toEqual([undefined, undefined]);
  expect(apiFetch).toHaveBeenCalledTimes(3);
});
describe("personal dashboard settings", () => {
  it("recovers corrupt settings and rejects unknown widgets and limits", () => {
    expect(parseDashboardPreferences("bad").hidden).toEqual([]);
    const p = parseDashboardPreferences(JSON.stringify({ order: ["tasks", "tasks", "secret"], hidden: ["secret", "new"], limits: { tasks: 20, new: 999 } }));
    expect(p.order[0]).toBe("tasks"); expect(p.order).not.toContain("secret");
    expect(p.hidden).toEqual(["new"]); expect(p.limits).toEqual({ tasks: 20 });
  });
  it("moves both forward and backwards without mutating input", () => {
    const order = ["new", "tasks", "flow"];
    expect(moveWidget(order, "new", "tasks")).toEqual(["tasks", "new", "flow"]);
    expect(moveWidget(order, "flow", "new")).toEqual(["flow", "new", "tasks"]);
    expect(order).toEqual(["new", "tasks", "flow"]);
  });
  it("preserves exclusive range and event in the drill-down", () => {
    const url = new URL(analyticsLink("year", "2026-10-01T00:00:00+05:00", "2027-01-01T00:00:00+05:00", "closed"), "http://local");
    expect(url.searchParams.get("measure")).toBe("closed");
    expect(url.searchParams.get("until")).toBe("2027-01-01T00:00:00+05:00");
  });
});
