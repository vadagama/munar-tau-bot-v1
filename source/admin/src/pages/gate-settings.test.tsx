import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../lib/api";
import { GateSettingsPage } from "./gate-settings";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("показывает виды ограждений в одной таблице с поиском", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    buildings: [],
    barriers: [
      { id: "gate", name: "Северный въезд", location: "У дома 1", active: false },
      { id: "wicket", name: "Калитка во двор", kind: "wicket", active: false },
    ],
  });
  render(<GateSettingsPage />);
  const table = await screen.findByRole("table");
  const gate = await within(table).findByRole("row", { name: /Северный въезд/ });
  expect(within(gate).getByText("Шлагбаум")).toBeInTheDocument();
  expect(within(table).queryByRole("columnheader", { name: "Смены" })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск ограждений" }), { target: { value: "КАЛИТКА" } });
  expect(within(table).queryByText("Северный въезд")).toBeNull();
  expect(within(table).getByText("Калитка во двор")).toBeInTheDocument();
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

it.each([
  ["Ворота на паркинг", "parking_gate"],
  ["Дверь в подъезд", "entrance_door"],
])("требует здание для типа %s и сохраняет его идентификатор", async (label, kind) => {
  vi.mocked(apiFetch).mockResolvedValue({ barriers: [], buildings: [{ id: "b1", name: "Дом 7" }] });
  render(<GateSettingsPage />);
  fireEvent.click(screen.getByText("Добавить ограждение"));
  const drawer = within(await screen.findByRole("dialog"));
  async function select(field: string, value: string) {
    fireEvent.mouseDown(drawer.getByLabelText(field, { selector: "input" }));
    fireEvent.click(await screen.findByText(value, { selector: ".field-select-item-option-content" }));
  }
  fireEvent.change(drawer.getByLabelText("Название"), { target: { value: "Вход" } });
  expect(drawer.queryByText("Здание")).toBeNull();
  await select("Тип ограждения", label);
  fireEvent.click(drawer.getByText("Сохранить"));
  expect(await drawer.findByText("Заполните это поле")).toBeInTheDocument();
  await select("Здание", "Дом 7");
  await select("Тип ограждения", "Калитка");
  expect(drawer.queryByText("Здание")).toBeNull();
  await select("Тип ограждения", label);
  fireEvent.click(drawer.getByText("Сохранить"));
  expect(await drawer.findByText("Заполните это поле")).toBeInTheDocument();
  await select("Здание", "Дом 7");
  fireEvent.click(drawer.getByText("Сохранить"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/barriers",
    expect.objectContaining({ method: "POST", body: { name: "Вход", kind, building_id: "b1" } })));
});

it.each([["Шлагбаум", "barrier"], ["Калитка", "wicket"]])(
  "проверяет и сохраняет координаты для типа %s", async (label, kind) => {
    const url = "/v1/access-applications/barriers";
    let barriers: Record<string, unknown>[] = [];
    vi.mocked(apiFetch).mockImplementation(async (_, request) => {
      if (request?.method === "POST") {
        barriers = [{ ...(request.body as object), id: "gate", active: true }];
      }
      return { barriers, buildings: [], supports_coordinates: true };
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
