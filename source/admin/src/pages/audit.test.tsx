import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuditPage } from "./audit";
import { apiFetch } from "../lib/api";

const language = vi.hoisted(() => ({ value: "ru" }));
vi.mock("../lib/identity", () => ({ useCabinetIdentity: () => ({identity:{me:{profile:{language:language.value}}}}) }));
vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each([["ru", "Завершение сеанса"], ["kk", "Сеансты аяқтау"]])("показывает событие и группу на языке %s, фильтрует по сотруднику", async (lang, label) => {
  language.value = lang;
  const person = { id: "employee-id", full_name: "Анна Соколова" };
  vi.mocked(apiFetch).mockImplementation(async path => path.endsWith("/actors")
    ? { items: [person] }
    : { entries: [{
      id: 1, at: "2026-12-06T10:00:00Z", action: "admin.session.revoke", entity_type: "access_session",
      entity_id: "internal-entity-id", actor_person_id: person.id, actor_name: person.full_name,
      emulated_person_id: null, reason: null,
    }], next_cursor: null });
  render(<AuditPage />);
  expect(await screen.findByRole("cell", { name: person.full_name })).toBeInTheDocument();
  expect(screen.getByRole("cell", {name:label})).toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"Развернуть запись"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:"Группировать по виду действия"}));
  expect(await screen.findByRole("heading", {name:label})).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Сеансы" })).toBeInTheDocument();
  expect(screen.queryByText(/internal/)).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Сотрудник" }));
  fireEvent.click(await screen.findByText(person.full_name, { selector: ".field-select-item-option-content" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/audit", {
    query: expect.objectContaining({ actor_person_id: person.id, view: "staff_activity" }),
  }));
});
