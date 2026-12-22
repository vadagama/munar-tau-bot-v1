import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReportsPage } from "./reports";
import { apiFetch } from "@munar/client/api";

const session = vi.hoisted(() => ({ identity: "one", roles: ["administrator"] }));
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
vi.mock("../lib/identity", () => ({ useCabinetIdentity: () => ({ roles: session.roles, identity: { id: session.identity } }) }));
const result = {
  available: true, is_test: false, filter_options: { buildings: [], assignees: [] },
  flows: { received: 3, completed: 1 }, snapshot: { open: 2 }, operational: { new: 1 },
  sample_sizes: { registered: 3 }, kpi: { available: true, configured: false },
  durations: { first_response: { calendar: { mean: 15, median: 10, n: 2 }, working: { n: 0 } } },
  rating: { mean: 5, rated: 1, author_closed: 1 },
  items: [{ id: "r1", number: "З-42", state: "new", category: "Двор", calendar_minutes: 15,
    assignee_name: "Ахметов Данияр Ерланович, Ким Алексей Сергеевич" }],
  total: 1, has_more: false,
};
beforeEach(() => { session.identity = "one"; session.roles = ["administrator"]; });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("председатель видит три вкладки и ссылку на карточку", async () => {
  session.roles = ["chairman"];
  vi.mocked(apiFetch).mockResolvedValue({ ...result, items: [
    ...result.items, { ...result.items[0], id: "r2", number: "З-43", assignee_name: null },
  ] });
  render(<ReportsPage/>);
  expect(await screen.findByRole("link", { name: "З-42" })).toHaveAttribute("href", "/requests?request=r1");
  expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Обращения", "Задания", "Заявки"]);
  expect(screen.queryByRole("heading", { name: "Поток за период" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Снимок на дату|Рабочая очередь|Первый ответ|Размеры выборок|Оценка авторов|Первые три месяца|Объектов в выборке|Дата запуска KPI|Порог «скоро срок»|Excel-экспорт|^Срез:/)).not.toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Расчёт" })).not.toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Исполнитель" })).toBeInTheDocument();
  expect(within(screen.getByRole("row", { name: /З-42/ })).getByText("Ахметов Данияр Ерланович, Ким Алексей Сергеевич")).toBeInTheDocument();
  expect(within(screen.getByRole("row", { name: /З-43/ })).getByText("Нет данных")).toBeInTheDocument();
  const excel = screen.getByRole("button", { name: "Скачать Excel" });
  expect(excel.nextElementSibling).toBe(screen.getByRole("button", { name: "Колонки" }));
});

it("исполнитель видит задания и заявки, без вкладки обращений и экспорта", async () => {
  session.roles = ["executor"];
  vi.mocked(apiFetch).mockResolvedValue({ ...result, items: [
    { id: "task1", number: "ЗД-37", title: "Освещение", assignee_name: "Ким Алексей Сергеевич" },
  ] });
  render(<ReportsPage/>);
  const row = await screen.findByRole("row", { name: /ЗД-37/ });
  expect(within(row).getByRole("cell", { name: "Ким Алексей Сергеевич" })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Исполнитель" })).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith("/v1/reports/tasks", expect.anything());
  expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Задания", "Заявки"]);
  expect(screen.queryByRole("button", { name: "Скачать Excel" })).not.toBeInTheDocument();
});

it("поздний ответ прежней персоны не раскрывается", async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(apiFetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({ ...result, items: [], flows: { received: 0 } });
  const view = render(<ReportsPage/>);
  session.identity = "two";
  view.rerender(<ReportsPage/>);
  await act(async () => finish(result));
  expect(screen.queryByRole("link", { name: "З-42" })).not.toBeInTheDocument();
});

it("Excel по заявкам ждёт готовности и запускает скачивание одним нажатием", async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/reports/export") return { id: "job1", state: "pending" };
    if (path === "/v1/reports/exports/job1") return { id: "job1", state: "ready" };
    if (path.endsWith("/url")) return { url: "https://private.test/download", filename: "report.xlsx" };
    if (path === "/v1/reports/applications") return { ...result, items: [
      { id: "app1", number: "ЗА-15", kind: "entrance_pass", state: "new", assignee_name: "Ахметов Данияр Ерланович" },
    ] };
    return result;
  });
  render(<ReportsPage/>);
  fireEvent.click(screen.getByRole("tab", { name: "Заявки" }));
  expect(await screen.findByRole("link", { name: "ЗА-15" })).toHaveAttribute("href", "/access-applications/app1");
  expect(screen.queryByRole("heading", { name: "Поток за период" })).not.toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Исполнитель" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Ахметов Данияр Ерланович" })).toBeInTheDocument();
  expect(screen.getByText("Пропуск в подъезд")).toBeInTheDocument();
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "Скачать Excel" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(apiFetch).toHaveBeenCalledWith("/v1/reports/export", expect.objectContaining({
    method: "POST", body: expect.objectContaining({ kind: "applications", from: expect.any(String), to: expect.any(String) }),
    idempotencyKey: expect.any(String),
  }));
  expect(click).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(click).toHaveBeenCalledTimes(1);
  expect(click.mock.contexts[0]).toMatchObject({ href: "https://private.test/download", download: "report.xlsx" });
});

it("при отказе в выдаче ссылки браузер не скачивает файл", async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/reports/export") return { id: "job1", state: "ready" };
    if (path.endsWith("/url")) throw new Error("Доступ отозван");
    return result;
  });
  render(<ReportsPage/>);
  await screen.findByRole("link", { name: "З-42" });
  fireEvent.click(screen.getByRole("button", { name: "Скачать Excel" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Доступ отозван");
  expect(click).not.toHaveBeenCalled();
});
