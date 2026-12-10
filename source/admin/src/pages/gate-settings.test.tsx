import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../lib/api";
import { GateSettingsPage } from "./gate-settings";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("показывает виды ограждений в одной таблице с поиском", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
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
