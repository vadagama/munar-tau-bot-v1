import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch } from "../lib/api";
import { AccessApplicationSettingsPage } from "./access-application-settings";

vi.mock("../lib/api", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  apiFetch: vi.fn(),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("при старой версии API показывает имеющиеся назначения без редактирования", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/assignment")) throw new ApiClientError("VALIDATION_FAILED",
      "Проверьте идентификаторы, формат и допустимость данных", 400);
    expect(path).toBe("/v1/access-applications/barriers");
    return {
      applications: [{ kind: "parking_access", is_test: false, person_id: "primary" }],
      staff: [{ id: "primary", full_name: "Дежурный парковки", is_test: false }],
    };
  });
  render(<AccessApplicationSettingsPage />);
  const row = await screen.findByRole("row", { name: /Доступ на паркинг/ });
  expect(within(row).getByText("Дежурный парковки")).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: /Редактировать/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Добавить вид заявки" })).toBeDisabled();
  expect(screen.getByText(/Редактирование будет доступно после обновления сервера/)).toBeInTheDocument();
});

it("показывает дежурного и резервного для каждого существующего вида заявки", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    assignments: [
      { kind: "gate_opening", is_test: false, person_id: "primary", reserve_person_id: "reserve" },
    ],
    staff: [
      { id: "primary", full_name: "Основной сотрудник", is_test: false },
      { id: "reserve", full_name: "Резервный сотрудник", is_test: false },
    ],
  });
  render(<AccessApplicationSettingsPage />);
  const gate = await screen.findByRole("row", { name: /Открыть шлагбаум/ });
  expect(within(gate).getByText("Основной сотрудник")).toBeInTheDocument();
  expect(within(gate).getByText("Резервный сотрудник")).toBeInTheDocument();
  for (const label of ["Постоянный проезд", "Доступ на паркинг", "Пропуск в подъезд"]) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  fireEvent.click(within(gate).getByRole("button", { name: /Редактировать/ }));
  const form = await screen.findByRole("dialog", { name: "Открыть шлагбаум" });
  expect(within(form).getByRole("combobox", { name: "Дежурный" })).toBeInTheDocument();
  expect(within(form).getByRole("combobox", { name: "Резервный дежурный" })).toBeInTheDocument();
  expect(within(form).queryByRole("combobox", { name: /Режим/ })).toBeNull();
});

it("сохраняет свой вид с ограждением, двумя дежурными и сроком реакции", async () => {
  vi.mocked(apiFetch).mockImplementation(async (_, req) => {
    if (req?.method === "POST") return { id: "variant", is_test: false, ...(req.body as object) };
    return {
      assignments: [],
      barriers: [{ id: "wicket", name: "Калитка во двор", kind: "wicket" }],
      staff: [
        { id: "primary", full_name: "Основной сотрудник", is_test: false },
        { id: "reserve", full_name: "Резервный сотрудник", is_test: false },
      ],
    };
  });
  render(<AccessApplicationSettingsPage />);
  await screen.findByRole("row", { name: /Открыть шлагбаум/ });
  fireEvent.click(screen.getByRole("button", { name: "Добавить вид заявки" }));
  const dialog = await screen.findByRole("dialog", { name: "Новый вид заявки" });
  const choose = async (label: string, option: string) => {
    fireEvent.mouseDown(within(dialog).getByLabelText(label, { selector: "input" }));
    fireEvent.click(await within(dialog).findByText(option, {
      selector: ".field-select-dropdown:not(.field-select-dropdown-hidden) .field-select-item-option-content",
    }));
  };
  fireEvent.change(within(dialog).getByLabelText("Название"), { target: { value: "Гостевой проход" } });
  await choose("Базовый сценарий", "Открыть шлагбаум");
  await choose("Ограждения", "Калитка во двор · Калитка");
  await choose("Дежурный", "Основной сотрудник");
  await choose("Резервный дежурный", "Резервный сотрудник");
  fireEvent.change(within(dialog).getByLabelText("Срок реакции, минут"), { target: { value: "7" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/variants", expect.objectContaining({
    method: "POST", body: expect.objectContaining({
      name: "Гостевой проход", kind: "gate_opening", barrier_ids: ["wicket"],
      person_id: "primary", reserve_person_id: "reserve", reaction_minutes: 7,
    }),
  })));
  expect(await screen.findByRole("row", { name: /Гостевой проход/ })).toBeInTheDocument();
});

it("удаляет созданный вид только после подтверждения", async () => {
  vi.mocked(apiFetch).mockImplementation(async (_, req) => {
    if (req?.method === "DELETE") return { id: "variant" };
    return {
      staff: [], assignments: [],
      variants: [{ id: "variant", name: "Гостевой проход", kind: "gate_opening",
        barrier_ids: [], building_ids: [], premises_ids: [], is_test: false }],
    };
  });
  render(<AccessApplicationSettingsPage />);
  const row = await screen.findByRole("row", { name: /Гостевой проход/ });
  expect(within(row).getByRole("button", { name: "Редактировать «Гостевой проход»" })).toBeEnabled();
  fireEvent.click(within(row).getByRole("button", { name: "Удалить «Гостевой проход»" }));
  const dialog = await screen.findByRole("dialog", { name: "Удалить «Гостевой проход»?" });
  expect(apiFetch).toHaveBeenCalledTimes(1);
  fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
  await waitFor(() => expect(screen.queryByRole("row", { name: /Гостевой проход/ })).toBeNull());
  expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/variants/variant", { method: "DELETE" });
  const base = screen.getByRole("row", { name: /Открыть шлагбаум/ });
  const baseDelete = within(base).getByRole("button", { name: /Удалить/ });
  expect(baseDelete).toBeDisabled();
  expect(baseDelete).toHaveAttribute("title", "Базовый вид заявки");
});
