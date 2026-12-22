import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { AccessApplicationSettingsPage } from "./access-application-settings";

vi.mock("@munar/client/api", async importOriginal => ({
  ...await importOriginal<typeof import("@munar/client/api")>(),
  apiFetch: vi.fn(),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("при старой версии API показывает имеющиеся назначения без редактирования", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/registry/time-rules") return { items: [] };
    if (path.endsWith("/assignment")) throw new ApiClientError("VALIDATION_FAILED",
      "Проверьте идентификаторы, формат и допустимость данных", 400);
    expect(path).toBe("/v1/access-applications/barriers");
    return {
      applications: [{ kind: "parking_access", is_test: false, person_id: "primary" }],
      staff: [{ id: "primary", full_name: "Дежурный парковки", is_test: false }],
    };
  });
  render(<AccessApplicationSettingsPage />);
  const row = await screen.findByRole("row", { name: /Постоянный доступ на паркинг/ });
  expect(within(row).getByText("Дежурный парковки")).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: "Постоянный доступ на паркинг" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Добавить вид заявки" })).toBeNull();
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
  for (const label of ["Постоянный доступ в ЖК", "Постоянный доступ на паркинг", "Постоянный доступ в подъезд"]) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  const parking = screen.getByRole("row", { name: /Постоянный доступ на паркинг/ });
  fireEvent.click(within(parking).getByRole("button", { name: "Постоянный доступ на паркинг" }));
  const parkingForm = await screen.findByRole("dialog", { name: "Постоянный доступ на паркинг" });
  fireEvent.click(within(parkingForm).getByRole("button", { name: "Отмена" }));

  fireEvent.click(within(gate).getByRole("button", { name: "Открыть шлагбаум" }));
  const form = await screen.findByRole("dialog", { name: "Открыть шлагбаум" });
  expect(within(form).getByRole("combobox", { name: "Дежурный" })).toBeInTheDocument();
  expect(within(form).getByRole("combobox", { name: "Резервный дежурный" })).toBeInTheDocument();
  expect(within(form).queryByRole("combobox", { name: /Режим/ })).toBeNull();
});

it("показывает ранее созданный вид без колонки сценария и кнопок действий", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
      staff: [], assignments: [],
      variants: [{ id: "variant", name: "Гостевой проход", kind: "gate_opening",
        barrier_ids: [], building_ids: [], premises_ids: [], is_test: false }],
  });
  render(<AccessApplicationSettingsPage />);
  const row = await screen.findByRole("row", { name: /Гостевой проход/ });
  expect(screen.queryByRole("button", { name: "Добавить вид заявки" })).toBeNull();
  expect(within(row).queryByRole("button", { name: "Редактировать «Гостевой проход»" })).toBeNull();
  expect(within(row).queryByRole("button", { name: /Удалить/ })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: /Базовый сценарий|Объекты/ })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Действия" })).toBeNull();
  expect(screen.getByRole("button", { name: "Клининг" })).toBeEnabled();
});

it("показывает срок реакции из настроек вида или актуального регламента", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/registry/time-rules") return { items: [
      { key: "gate_response", version: 2, params: { hours: 2.5 / 60, clock: "calendar" } },
      { key: "gate_response", version: 1, params: { hours: 1, clock: "calendar" } },
      { key: "parking_access_processing", version: 1, params: { hours: 24, clock: "calendar" } },
      { key: "permanent_vehicle_processing", version: 1, params: { hours: 24, clock: "calendar" } },
      { key: "cleaning_processing", version: 1, params: { hours: 8, clock: "calendar" } },
      { key: "entrance_pass_issue", version: 1, params: '{"hours":24,"clock":"working"}' },
    ] };
    return {
      assignments: [], staff: [],
      kinds: [{ kind: "parking_access", name: null, reaction_seconds: 300 }],
      variants: [{ id: "guest", name: "Гостевой проезд", kind: "gate_opening", reaction_minutes: 8 }],
    };
  });
  render(<AccessApplicationSettingsPage />);

  for (const [name, duration] of [
    ["Открыть шлагбаум", "150 сек"],
    ["Постоянный доступ в подъезд", "24 ч (рабочее время)"],
    ["Постоянный доступ на паркинг", "5 мин"],
    ["Гостевой проезд", "8 мин"],
    ["Постоянный доступ в ЖК", "24 ч"],
    ["Клининг", "8 ч"],
  ] as const) {
    const row = await screen.findByRole("row", { name: new RegExp(name) });
    expect(await within(row).findByText(duration)).toBeInTheDocument();
  }
});

it("показывает названия зданий и дежурного в настройках клининга", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    assignments: [], staff: [], buildings: [{ id: "building", name: "Дом 7" }],
  });
  render(<AccessApplicationSettingsPage />);

  fireEvent.click(await screen.findByRole("button", { name: "Клининг" }));
  const form = await screen.findByRole("dialog", { name: "Клининг" });
  expect(within(form).getByRole("textbox", { name: "Название заявки" })).toHaveValue("Клининг");
  expect(within(form).getByRole("combobox", { name: "Дежурный" })).toBeInTheDocument();
  expect(within(form).getByRole("list", { name: "Здания, которые может выбрать житель" })).toHaveTextContent("Дом 7");
});
