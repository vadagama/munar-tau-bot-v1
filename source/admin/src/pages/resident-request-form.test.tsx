import type { FormEvent } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hasRequiredRequestFields, requestKinds, ResidentRequestDetail, ResidentRequestForm } from "../../../resident/src/request-view";

vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn().mockResolvedValue({ premises: [] }) }));
afterEach(cleanup);

it.each(Object.keys(requestKinds))("требует описание перед отправкой обращения вида %s", kind => {
  const save = vi.fn();
  const props = {
    kk: false, busy: false, kind, location: "100/7 корпус 0 квартира 4",
    creating: true, setKind: vi.fn(), setLocation: vi.fn(), setDescription: vi.fn(),
    onChange: vi.fn(), onCancel: vi.fn(), onSubmit: (event: FormEvent) => { event.preventDefault(); save(); },
  };
  const { rerender } = render(<ResidentRequestForm {...props} description="   " />);
  const button = screen.getByRole("button", { name: "Отправить" });
  expect(screen.getByRole("textbox", { name: "Описание" })).toBeRequired();
  expect(button).toBeDisabled();
  rerender(<ResidentRequestForm {...props} description="Описание проблемы" />);
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(save).toHaveBeenCalledOnce();
});

it("проверяет обязательные поля одинаково для нового вида и редактирования", () => {
  const values = { kind: "new_kind", location: "Место", description: "Описание" };
  expect(hasRequiredRequestFields(values)).toBe(true);
  expect(hasRequiredRequestFields({ ...values, location: " " })).toBe(false);
  expect(hasRequiredRequestFields({ ...values, description: "x".repeat(10001) })).toBe(false);
  render(<ResidentRequestForm {...values} kk={false} busy={false} description=""
    setKind={vi.fn()} setLocation={vi.fn()} setDescription={vi.fn()}
    onChange={vi.fn()} onCancel={vi.fn()} onSubmit={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
});

it("показывает исходные материалы в описании и сохраняет повторный текст в ответе", async () => {
  const { apiFetch } = await import("@munar/client/api");
  const initial = { id: "first", text: "Нет тепла", channel: "resident", author_person_id: "author", created_at: "2026-12-14T12:00:00Z" };
  const file = { owner_type: "message", status: "complete", mime: "application/pdf" };
  vi.mocked(apiFetch).mockResolvedValueOnce({
    id: "req", state: "in_work", number: "З-26-00036", created_by: "author", description: initial.text,
    created_at: "2026-12-13T11:00:00Z", open_at: initial.created_at,
    messages: [initial, { ...initial, id: "reply", created_at: "2026-12-14T12:10:00Z" }],
    attachments: [{ ...file, id: "1", owner_id: initial.id, filename: "first.pdf" },
      { ...file, id: "2", owner_id: "reply", filename: "reply.pdf" }],
  }).mockResolvedValueOnce({ items: [] });
  render(<ResidentRequestDetail id="req" lang="ru" />);
  const description = (await screen.findByText("Описание")).parentElement!;
  const thread = screen.getByText("Переписка").parentElement!;
  expect(within(description).getByRole("button", { name: "Просмотреть: first.pdf" })).toBeInTheDocument();
  expect(description).not.toHaveTextContent("first.pdf");
  expect(thread).toHaveTextContent("Обращение создано");
  expect(within(thread).queryByRole("button", { name: "Просмотреть: first.pdf" })).toBeNull();
  expect(within(thread).getByRole("button", { name: "Просмотреть: reply.pdf" })).toBeInTheDocument();
  expect(screen.getAllByText(initial.text)).toHaveLength(2);
});

it.each(["confirm_result", "return_result"])("приёмка работ — %s", async action => {
  const { apiFetch } = await import("@munar/client/api");
  const api = vi.mocked(apiFetch);
  api.mockClear().mockImplementation(async path => {
    if (path.endsWith("/visits")) return { items: [] };
    if (path.includes("/favorites/")) return { favorited: false };
    return { id: "req", state: "awaiting_confirmation", can_act_as_author: true, version: 4,
      created_at: "2026-12-14T12:00:00Z", messages: [], attachments: [], confirmation: { version: 2, payload: {} } };
  });
  render(<ResidentRequestDetail id="req" lang="ru" />);
  const confirm = await screen.findByRole("button", { name: "Подтвердить результат" });
  const rework = screen.getByRole("button", { name: "Вернуть на доработку" });
  const label = "Причина возврата на доработку";
  expect(screen.queryByLabelText(label)).toBeNull();
  if (action === "confirm_result") {
    fireEvent.click(confirm);
  } else {
    fireEvent.click(rework);
    const reason = screen.getByLabelText(label);
    const send = screen.getByRole("button", { name: "Отправить" });
    fireEvent.change(reason, { target: { value: "  " } });
    expect(send).toBeDisabled();
    expect(api.mock.calls.some(([path]) => path.endsWith("/transitions"))).toBe(false);
    fireEvent.change(reason, { target: { value: " Нет тепла " } });
    fireEvent.click(send);
  }
  expect(api).toHaveBeenCalledWith("/v1/requests/req/transitions", expect.objectContaining({
    method: "POST", body: { action, expected_version: 4, reason: action === "return_result" ? "Нет тепла" : "",
      payload: { confirmation_version: 2 } },
  }));
});

it.each([1, 3, 5])("показывает оценку %i звёздами и не предлагает открыть обращение повторно", async value => {
  const { apiFetch } = await import("@munar/client/api");
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/visits")) return { items: [] };
    if (path.includes("/favorites/")) return { favorited: false };
    return { id: "req", state: "closed", can_act_as_author: true, rating: { value },
      reopen_until: new Date(Date.now() + 86400000).toISOString(), messages: [], attachments: [],
      created_at: "2026-12-14T12:00:00Z" };
  });
  render(<ResidentRequestDetail id="req" lang="ru" />);
  const rating = await screen.findByRole("img", { name: `Оценка ${value} из 5` });
  const stars = Array.from(rating.querySelectorAll("svg"));
  expect(stars).toHaveLength(5);
  expect(stars.map(star => star.getAttribute("fill") !== "none"))
    .toEqual([1, 2, 3, 4, 5].map(position => position <= value));
  expect(screen.queryByRole("button", { name: "Открыть повторно" })).toBeNull();
});
