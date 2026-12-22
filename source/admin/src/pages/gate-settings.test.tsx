import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "@munar/client/api";
import { GateSettingsPage } from "./gate-settings";

vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("показывает виды ограждений в одной таблице с поиском", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    buildings: [{ id: "b1", name: "100/7 корпус 0" }],
    barriers: [
      { id: "gate", name: "Северный въезд", location: "У дома 1", active: false },
      { id: "door", name: "100/7 корпус 0", location: "100/7 корпус 0", building_id: "b1", kind: "entrance_door", active: true },
      { id: "wicket", name: "Калитка во двор", kind: "wicket", description: "Рядом с детской площадкой", latitude: 43, longitude: 76, active: false },
    ],
  });
  render(<GateSettingsPage />);
  const table = await screen.findByRole("table");
  const gate = await within(table).findByRole("row", { name: /Северный въезд/ });
  expect(within(gate).getByText("Шлагбаум")).toBeInTheDocument();
  expect(within(gate).getByText("У дома 1")).toBeInTheDocument();
  expect(within(table).getAllByText("100/7 корпус 0")).toHaveLength(1);
  expect(within(table).queryByRole("columnheader", { name: "Смены" })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск ограждений" }), { target: { value: "КАЛИТКА" } });
  expect(within(table).queryByText("Северный въезд")).toBeNull();
  expect(within(table).getByText("Калитка во двор")).toBeInTheDocument();
  expect(within(table).getByText("43, 76")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск ограждений" }), { target: { value: "детской" } });
  expect(within(table).getByText("Рядом с детской площадкой")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск ограждений" }), { target: { value: "" } });
  fireEvent.mouseDown(screen.getByLabelText("Тип ограждения", { selector: "input" }));
  fireEvent.click(await screen.findByText("Калитка", { selector: ".field-select-item-option-content" }));
  expect(within(table).queryByText("Северный въезд")).toBeNull();
});

it("ZAY-03: показывает серверную ошибку сохранения статуса", async () => {
  vi.mocked(apiFetch).mockImplementation(async (_, request) => {
    if (request?.method === "PATCH") throw new Error("Не удалось сохранить статус");
    return {
      buildings: [],
      barriers: [{ id: "gate", name: "Северный въезд", location: "У дома 1", active: false }],
    };
  });
  render(<GateSettingsPage />);
  expect(await screen.findByText("Северный въезд")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Включить Северный въезд" }));
  expect(await screen.findByText("Не удалось сохранить статус")).toBeInTheDocument();
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/barriers/gate", {
    method: "PATCH", body: { active: true },
  }));
});

it("открывает ограждение по названию, сохраняет изменения и обновляет строку", async () => {
  let barrier = {
    id: "gate", name: "Северный въезд", kind: "entrance_door", active: true,
    building_id: "b1", location: "", latitude: 43, longitude: 76, description: "Старое описание",
  };
  let attempts = 0;
  vi.mocked(apiFetch).mockImplementation(async (_, request) => {
    if (request?.method === "PUT") {
      if (++attempts === 1) throw new Error("Не удалось сохранить изменения");
      barrier = { ...barrier, name: "Главный вход", description: "" };
      return barrier;
    }
    return {
      barriers: [barrier], buildings: [{ id: "b1", name: "Дом 7" }],
      supports_coordinates: true, supports_description: true, supports_editing: true,
    };
  });
  render(<GateSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Северный въезд" }));
  const drawer = within(await screen.findByRole("dialog"));
  expect(drawer.getByLabelText("Название")).toHaveValue("Северный въезд");
  expect(drawer.getByLabelText("Координаты")).toHaveValue("43, 76");
  expect(drawer.getByLabelText("Описание")).toHaveValue("Старое описание");
  expect(drawer.getByText("Дом 7")).toBeInTheDocument();
  fireEvent.change(drawer.getByLabelText("Название"), { target: { value: "Главный вход" } });
  fireEvent.change(drawer.getByLabelText("Описание"), { target: { value: "" } });
  fireEvent.click(drawer.getByRole("button", { name: "Сохранить" }));
  expect(await drawer.findByText("Не удалось сохранить изменения")).toBeInTheDocument();
  expect(drawer.getByLabelText("Название")).toHaveValue("Главный вход");
  fireEvent.click(drawer.getByRole("button", { name: "Сохранить" }));
  expect(await screen.findByRole("button", { name: "Главный вход" })).toBeInTheDocument();
  expect(screen.queryByText("Старое описание")).toBeNull();
  expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/barriers/gate/details", {
    method: "PUT", body: { name: "Главный вход", kind: "entrance_door", building_id: "b1", latitude: 43, longitude: 76 },
  });
});

it.each([
  ["Шлагбаум", "barrier", false],
  ["Калитка", "wicket", false],
  ["Ворота на паркинг", "parking_gate", true],
  ["Дверь в подъезд", "entrance_door", true],
])("сохраняет координаты и описание для типа %s", async (label, kind, needsBuilding) => {
  vi.mocked(apiFetch).mockResolvedValue({
    barriers: [], buildings: [{ id: "b1", name: "Дом 7" }],
    supports_coordinates: true, supports_description: true,
  });
  render(<GateSettingsPage />);
  fireEvent.click(screen.getByText("Добавить ограждение"));
  const drawer = within(await screen.findByRole("dialog"));
  async function select(field: string, value: string) {
    fireEvent.mouseDown(drawer.getByLabelText(field, { selector: "input" }));
    fireEvent.click(await screen.findByText(value, { selector: ".field-select-item-option-content" }));
  }
  fireEvent.change(drawer.getByLabelText("Название"), { target: { value: "Вход" } });
  fireEvent.change(drawer.getByLabelText("Координаты"), { target: { value: "43.25, 76.9" } });
  fireEvent.change(drawer.getByLabelText("Описание"), { target: { value: "  Со стороны двора  " } });
  expect(drawer.queryByText("Здание")).toBeNull();
  await select("Тип ограждения", label);
  if (needsBuilding) {
    fireEvent.click(drawer.getByText("Сохранить"));
    expect(await drawer.findByText("Заполните это поле")).toBeInTheDocument();
    await select("Здание", "Дом 7");
    await select("Тип ограждения", "Калитка");
    expect(drawer.queryByText("Здание")).toBeNull();
    await select("Тип ограждения", label);
    fireEvent.click(drawer.getByText("Сохранить"));
    expect(await drawer.findByText("Заполните это поле")).toBeInTheDocument();
    await select("Здание", "Дом 7");
  }
  fireEvent.click(drawer.getByText("Сохранить"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/barriers",
    expect.objectContaining({
      method: "POST",
      body: { name: "Вход", kind, latitude: 43.25, longitude: 76.9, description: "Со стороны двора", ...(needsBuilding ? { building_id: "b1" } : {}) },
    })));
});

it.each([["Шлагбаум", "barrier"], ["Калитка", "wicket"]])(
  "проверяет и сохраняет координаты для типа %s", async (label, kind) => {
    const url = "/v1/access-applications/barriers";
    let barriers: Record<string, unknown>[] = [];
    vi.mocked(apiFetch).mockImplementation(async (_, request) => {
      if (request?.method === "POST") {
        barriers = [{ ...(request.body as object), id: "gate", active: true }];
      }
      return { barriers, buildings: [], supports_coordinates: true, supports_description: true };
    });
    render(<GateSettingsPage />);
    fireEvent.click(screen.getByText("Добавить ограждение"));
    const drawer = within(await screen.findByRole("dialog"));
    fireEvent.change(drawer.getByLabelText("Название"), { target: { value: "Северный вход" } });
    fireEvent.mouseDown(drawer.getByLabelText("Тип ограждения", { selector: "input" }));
    fireEvent.click(await screen.findByText(label, { selector: ".field-select-item-option-content" }));
    expect(drawer.queryByLabelText("Здание")).toBeNull();
    const field = drawer.getByLabelText("Координаты");
    fireEvent.change(field, { target: { value: "91, 76" } });
    fireEvent.click(drawer.getByText("Сохранить"));
    expect(await drawer.findByText(/Укажите широту/)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith(url, expect.objectContaining({ method: "POST" }));
    fireEvent.change(field, { target: { value: "43.238949, 76.889709" } });
    fireEvent.click(drawer.getByText("Сохранить"));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(url, expect.objectContaining({
      method: "POST", body: { name: "Северный вход", kind, latitude: 43.238949, longitude: 76.889709 },
    })));
    expect(await within(screen.getByRole("table")).findByText("43.238949, 76.889709")).toBeVisible();
  },
);
