import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { HomePage } from "./home";
import { useDashboardResource } from "../lib/dashboard";
const harness = vi.hoisted(() => ({ widgets: [{ id: "action", title: "Требуют вашего действия", total: 132, href: "/requests?dashboard_queue=attention", items: Array.from({ length: 20 }, (_, i) => ({ id: String(i), label: `Обращение ${i}`, href: `/requests?request=${i}`, state: "in_work", overdue: i === 0 })) }], profile: "p", analytics: false }));
vi.mock("../lib/dashboard", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/dashboard")>(),
  useDashboardIdentity: () => ({ identity: { me: { profile: { id: harness.profile }, person: { id: harness.profile, is_test: false }, session: { started_at: "2026-12-06T00:00:00Z", total_limit_seconds: 43200, idle_limit_seconds: 7200 } } }, key: harness.profile }),
  useDashboardResource: vi.fn((path: string) => path === "/v1/dashboard"
    ? { data: { widgets: harness.widgets, analytics: harness.analytics, registration_analytics: true, assistant: { state: "disabled" } }, loading: false }
    : { loading: true }),
}));
// Панель ассистента — предмет assistant-panel.test.tsx; здесь она не рендерится.
vi.mock("../assistant/assistant-panel", () => ({ AssistantPanel: () => null }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); harness.profile = "p"; harness.analytics = false; });
describe("HomePage", () => {
  it("показывает слот и меняет местами два виджета только после отпускания", () => {
    const originalWidgets = harness.widgets;
    harness.widgets = [
      ...originalWidgets,
      { id: "new", title: "Новые обращения", total: 0, href: "/requests", items: [] },
      { id: "tasks", title: "Задания", total: 0, href: "/tasks", items: [] },
    ];
    const storageKey = "dashboard:v1:p:p:false";
    const originalHitTest = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    const hitTest = vi.fn();
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hitTest });
    try {
      const { container } = render(<MemoryRouter><HomePage /></MemoryRouter>);
      const grid = container.querySelector(".home-grid")!;
      const source = within(grid as HTMLElement).getByRole("region", { name: "Новые обращения" });
      const middle = within(grid as HTMLElement).getByRole("region", { name: "Требуют вашего действия" });
      const target = within(grid as HTMLElement).getByRole("region", { name: "Задания" });
      const handle = within(source).getByTitle("Перетащить виджет");
      Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
      const pointer = (name: string) => fireEvent(handle, Object.assign(new MouseEvent(name, {
        bubbles: true, cancelable: true, button: 0,
      }), { pointerId: 1 }));

      pointer("pointerdown");
      hitTest.mockReturnValue(target);
      pointer("pointermove");
      expect(source).toHaveAttribute("data-drop-preview", "true");
      expect(source).toHaveStyle({ order: "2" });
      expect(target).toHaveStyle({ order: "0" });
      expect(middle).toHaveStyle({ order: "1" });
      expect(localStorage.getItem(storageKey)).toBeNull();

      hitTest.mockReturnValue(source);
      pointer("pointermove");
      expect(source).toHaveAttribute("data-drop-preview", "true");
      fireEvent.keyDown(window, { key: "Escape" });
      pointer("pointerup");
      expect(source).not.toHaveAttribute("data-drop-preview");
      expect(Array.from(grid.children)).toEqual([source, middle, target]);
      expect(localStorage.getItem(storageKey)).toBeNull();

      pointer("pointerdown");
      hitTest.mockReturnValue(target);
      pointer("pointermove");
      hitTest.mockReturnValue(source);
      pointer("pointerup");
      expect(Array.from(grid.children)).toEqual([target, middle, source]);
      expect(JSON.parse(localStorage.getItem(storageKey)!).order.filter((id: string) => ["new", "action", "tasks"].includes(id)))
        .toEqual(["tasks", "action", "new"]);
      expect(source).not.toHaveAttribute("data-drop-preview");
    } finally {
      harness.widgets = originalWidgets;
      if (originalHitTest) Object.defineProperty(document, "elementFromPoint", originalHitTest);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("uses complete count and real entity links, without a duplicate overdue widget or disabled AI", () => {
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByTitle("132")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Обращение 0" })).toHaveAttribute("href", "/requests?request=0");
    expect(screen.queryByText(/Просрочено обращений:/)).not.toBeInTheDocument();
    expect(screen.queryByText("AI-ассистент")).not.toBeInTheDocument();
    expect(screen.queryByText("Сеанс")).not.toBeInTheDocument();
    expect(screen.queryByText("Обращение 5")).not.toBeInTheDocument();
  });
  it("restores the row limit and visibility only for the current person", () => {
    localStorage.setItem("dashboard:v1:p:p:false", JSON.stringify({ order: ["action"], hidden: [], limits: { action: 10 } }));
    const view = render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByText("Обращение 9")).toBeInTheDocument();
    harness.profile = "other"; view.rerender(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.queryByText("Обращение 9")).not.toBeInTheDocument();
  });
  it("hides a widget through settings and persists the choice", () => {
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Настроить виджеты" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("switch", { name: "Показывать: Требуют вашего действия" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Готово" }));
    expect(screen.queryByRole("link", { name: "Обращение 0" })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("dashboard:v1:p:p:false")!).hidden).toEqual(["action"]);
  });
  it("shows a hidden widget again through settings", () => {
    localStorage.setItem("dashboard:v1:p:p:false", JSON.stringify({ order: ["action"], hidden: ["action"], limits: {} }));
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Обращение 0" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Настроить виджеты" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("switch", { name: "Показывать: Требуют вашего действия" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Готово" }));
    expect(screen.getByRole("link", { name: "Обращение 0" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("dashboard:v1:p:p:false")!).hidden).toEqual([]);
  });
  it("переключает все графики из шапки и запоминает период для текущей персоны", () => {
    harness.analytics = true;
    const requests = vi.mocked(useDashboardResource);
    const view = render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByRole("radio", { name: "Месяц" })).toBeChecked();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    requests.mockClear();

    fireEvent.click(screen.getByRole("radio", { name: "Неделя" }));
    const paths = requests.mock.calls.map(([path]) => path);
    expect(new Set(paths.filter(path => path?.includes("?period=")))).toEqual(new Set([
      "/v1/dashboard/analytics?period=week",
      "/v1/dashboard/application-analytics?period=week",
      "/v1/dashboard/tasks-analytics?period=week",
      "/v1/dashboard/quality-analytics?period=week",
      "/v1/dashboard/incidents-analytics?period=week",
      "/v1/dashboard/registrations-analytics?period=week",
    ]));
    expect(paths).toContain("/v1/dashboard/tasks-workload");
    expect(screen.getByRole("link", { name: "Обращение 0" })).toBeInTheDocument();
    view.unmount();

    const reopened = render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByRole("radio", { name: "Неделя" })).toBeChecked();
    harness.profile = "other";
    reopened.rerender(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByRole("radio", { name: "Месяц" })).toBeChecked();
  });
});
