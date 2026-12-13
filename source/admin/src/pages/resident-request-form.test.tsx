import type { FormEvent } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hasRequiredRequestFields, requestKinds, ResidentRequestForm } from "../../../resident/src/request-view";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn().mockResolvedValue({ premises: [] }) }));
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
