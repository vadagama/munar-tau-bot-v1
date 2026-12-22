import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuditPage } from "./audit";
import { apiFetch } from "@munar/client/api";

const language = vi.hoisted(() => ({ value: "ru" }));
vi.mock("../lib/identity", () => ({ useCabinetIdentity: () => ({identity:{me:{profile:{language:language.value}}}}) }));
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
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
  expect(screen.getByRole("columnheader", { name: lang === "kk" ? /Пайдаланушы/ : /Пользователь/ })).toBeInTheDocument();
  expect(screen.getByRole("cell", {name:label})).toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"Развернуть запись"})).not.toBeInTheDocument();
  const grouping = screen.getByRole("switch", { name: lang === "kk" ? "Әрекеттер бойынша" : "По действиям" });
  const endDate = screen.getByRole("textbox", { name: "Конец периода" });
  expect(endDate.compareDocumentPosition(grouping) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(grouping).not.toBeChecked();
  fireEvent.click(grouping);
  expect(grouping).toBeChecked();
  expect(await screen.findByRole("heading", {name:label})).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Сеансы" })).toBeInTheDocument();
  expect(screen.queryByText(/internal/)).not.toBeInTheDocument();
  fireEvent.click(grouping);
  expect(grouping).not.toBeChecked();
  expect(screen.queryByRole("heading", { name: label })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Сотрудник" }));
  fireEvent.click(await screen.findByText(person.full_name, { selector: ".field-select-item-option-content" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/audit", {
    query: expect.objectContaining({ actor_person_id: person.id, view: "staff_activity" }),
  }));
});

it("открывает связанное обращение и фильтрует по полному дню Алматы", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path.endsWith("/actors")
    ? { items: [] }
    : { entries: [{
      id: 1, at: "2026-12-19T18:59:59Z", action: "request.start_work", entity_type: "request",
      entity_id: "request-1", actor_person_id: "employee-id", actor_name: "Анна Соколова",
      emulated_person_id: null, reason: null,
    }], next_cursor: null });
  render(<AuditPage />);
  expect(await screen.findByRole("link", { name: "Обращения" })).toHaveAttribute("href", "/requests?request=request-1&entity_page=1");
  for (const name of ["Начало периода", "Конец периода"]) {
    const field = screen.getByRole("textbox", { name });
    expect(field).toHaveAttribute("placeholder", "__.__.____");
    fireEvent.change(field, { target: { value: "19.12.2026" } });
  }
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/audit", {
    query: expect.objectContaining({ from: "2026-12-19T00:00:00+05:00", to: "2026-12-19T23:59:59.999999+05:00" }),
  }));
});
