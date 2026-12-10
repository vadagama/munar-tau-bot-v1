import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../lib/api";
import { GateSettingsPage } from "./gate-settings";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("ZAY-03: показывает назначение смены и серверную ошибку активации", async () => {
  vi.mocked(apiFetch).mockImplementation(async (_, request) => {
    if (request?.method === "PATCH") throw new Error("Сначала настройте смену и регламент реакции охраны");
    return {
      barriers: [{ id: "gate", name: "Северный въезд", location: "У дома 1", active: false }],
      shifts: [{ id: "shift", barrier_id: "gate", is_test: false, starts_at: "2026-12-10T03:00:00Z",
        ends_at: "2026-12-10T07:00:00Z", primary_person_id: "duty", reserve_person_id: "reserve" }],
      staff: [{ id: "duty", full_name: "Дежурный", is_test: false }, { id: "reserve", full_name: "Резервный", is_test: false }],
    };
  });
  render(<GateSettingsPage />);
  expect(await screen.findByText("Северный въезд")).toBeInTheDocument();
  expect(screen.getByText("Дежурный")).toBeInTheDocument();
  expect(screen.getByText("Резервный")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Включить Северный въезд" }));
  expect(await screen.findByText("Сначала настройте смену и регламент реакции охраны")).toBeInTheDocument();
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/barriers/gate", {
    method: "PATCH", body: { active: true },
  }));
});
