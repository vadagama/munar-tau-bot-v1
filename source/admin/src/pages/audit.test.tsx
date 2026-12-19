import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuditPage } from "./audit";
import { apiFetch } from "../lib/api";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("показывает имя и название сущности, фильтрует записи по выбранному сотруднику", async () => {
  const person = { id: "employee-id", full_name: "Анна Соколова" };
  vi.mocked(apiFetch).mockImplementation(async path => path.endsWith("/actors")
    ? { items: [person] }
    : { entries: [{
      id: 1, at: "2026-12-06T10:00:00Z", action: "request.create", entity_type: "request",
      entity_id: "internal-entity-id", actor_person_id: person.id, actor_name: person.full_name,
      emulated_person_id: null, reason: null,
    }], next_cursor: null });
  render(<AuditPage />);
  expect(await screen.findByRole("cell", { name: person.full_name })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:"Группировать по виду действия"}));
  expect(await screen.findByRole("heading", {name:"Создание обращения"})).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Обращения" })).toBeInTheDocument();
  expect(screen.queryByText(/internal/)).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Сотрудник" }));
  fireEvent.click(await screen.findByText(person.full_name, { selector: ".field-select-item-option-content" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/audit", {
    query: expect.objectContaining({ actor_person_id: person.id, view: "staff_activity" }),
  }));
});
