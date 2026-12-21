import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PremisesApplication } from "../../../resident/src/premises-application";
import { apiFetch } from "../lib/api";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(cleanup);

it("REG-11: упорядочивает дома и помещения даже при строковой сортировке на сервере", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    buildings: ["10", "2"].map(code => ({ code, id: "house-" + code, construction_phase: 1 })),
    suggestions: [],
  }).mockResolvedValueOnce({ items: ["1", "10", "11", "12", "2", "5", "6"] });
  render(<PremisesApplication lang="ru" onClose={vi.fn()} />);
  const house = await screen.findByLabelText("Дом");
  expect(within(house).getAllByRole("option").map(item => item.textContent))
    .toEqual(["Выберите дом", "2", "10"]);
  fireEvent.change(screen.getByLabelText("Тип помещения"), { target: { value: "apartment" } });
  expect(screen.getByRole("option", { name: "Родственник" })).toHaveValue("other");
  fireEvent.change(house, { target: { value: "house-2" } });
  const numbers = within(screen.getByLabelText("Номер помещения"));
  await numbers.findByRole("option", { name: "12" });
  expect(numbers.getAllByRole("option").map(item => item.textContent))
    .toEqual(["Выберите номер", "1", "2", "5", "6", "10", "11", "12"]);
});

it("отправляет заявку из реестра после проверки адреса без согласия", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    buildings: [],
    suggestions: [{ id: "room", code: "24F1", kind: "apartment", number: "5", role: "owner" }],
    terms: { version: "old-api", ru: "Условия", kk: "Шарттар" },
  }).mockResolvedValueOnce({});
  const close = vi.fn();
  render(<PremisesApplication lang="ru" onClose={close} />);
  fireEvent.change(await screen.findByLabelText("Помещение из реестра"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Проверить анкету" }));

  expect(screen.getByText("24F1 квартира 5 · Собственник")).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText("Условия обработки персональных данных")).toBeNull();
  const submit = screen.getByRole("button", { name: "Отправить на проверку" });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(apiFetch).toHaveBeenLastCalledWith("/v1/resident/premises/applications", expect.objectContaining({
    method: "POST", idempotencyKey: expect.any(String), body: { suggestion_id: "room" },
  }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
