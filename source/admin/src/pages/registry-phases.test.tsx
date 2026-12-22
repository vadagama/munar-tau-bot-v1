import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RegistryPhasesPage } from "./registry-phases";
import { apiFetch } from "@munar/client/api";
vi.mock("@munar/client/api", async importOriginal => ({ ...await importOriginal<typeof import("@munar/client/api")>(), apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
const phases = [1, 2, 3, 4, 5].map(id => ({ id, name: `${id}-я очередь` }));
it("ищет очереди по зданию, фильтрует по составу и сохраняет поиск после обновления", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/buildings")
    ? [{ id: "b1", code: "107/1", construction_phase: 1 }, { id: "b2", code: "108/2", construction_phase: 2 }]
    : path.endsWith("/phases") ? phases : [{ id: "p1", building_id: "b1" }] }));
  render(<RegistryPhasesPage />);
  expect(await screen.findByRole("button", {name:"1-я очередь"})).toBeVisible();
  expect(screen.queryByText("107/1")).toBeNull();
  fireEvent.change(screen.getByLabelText("Поиск очередей"), { target: { value: "108/2" } });
  expect(screen.getByRole("button", {name:"2-я очередь"})).toBeVisible();
  expect(screen.queryByText("107/1")).toBeNull();
  fireEvent(window, new Event("cabinet:refresh-page"));
  await waitFor(() => expect(screen.getByLabelText("Поиск очередей")).toHaveValue("108/2"));
  fireEvent.change(screen.getByLabelText("Поиск очередей"), { target: { value: "" } });
  fireEvent.mouseDown(screen.getByLabelText("Наличие зданий", { selector: "input" }));
  fireEvent.click(await screen.findByText("Без зданий", { selector: ".field-select-item-option-content" }));
  expect(screen.queryByText("107/1")).toBeNull();
  expect(screen.queryByText("108/2")).toBeNull();
  expect(screen.getByRole("button", {name:"5-я очередь"})).toBeVisible();
});
it("показывает ошибку загрузки", async () => {
  vi.mocked(apiFetch).mockRejectedValue(new Error("Нет доступа к реестру"));
  render(<RegistryPhasesPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Нет доступа к реестру");
});


it("переименовывает и удаляет очередь через подтверждение", async () => {
  let catalog = [{ id: 1, name: "1-я очередь" }];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "PATCH") { catalog = [{ id: 1, name: "Южная очередь" }]; return catalog[0]; }
    if (options?.method === "DELETE") { catalog = []; return { deleted: true }; }
    if (path.endsWith("/phases")) return { items: catalog, can_edit: true };
    if (path.endsWith("/buildings")) return { items: [{ id: "b1", name: "Дом", construction_phase: catalog[0]?.id ?? null }] };
    return { items: [{ id: "p1", building_id: "b1" }] };
  });
  render(<RegistryPhasesPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Изменить" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Название очереди" }), { target: { value: "Южная очередь" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Сохранить" }));
  expect(await screen.findByRole("button", { name: "Южная очередь" })).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith("/v1/registry/phases/1", { method: "PATCH", body: { name: "Южная очередь" } });
  fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Зданий в очереди: 1");
  expect(apiFetch).not.toHaveBeenCalledWith("/v1/registry/phases/1", { method: "DELETE" });
  fireEvent.click(screen.getByRole("button", { name: "Удалить очередь" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Южная очередь" })).not.toBeInTheDocument());
  expect(apiFetch).toHaveBeenCalledWith("/v1/registry/phases/1", { method: "DELETE" });
  expect(screen.getByRole("row", { name: /Не указана 1/ })).toBeInTheDocument();
});
