import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PremisesApplication } from "../../../resident/src/premises-application";
import { apiFetch } from "@munar/client/api";

vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.mocked(apiFetch).mockReset();
});

it("REG-11: упорядочивает дома и помещения даже при строковой сортировке на сервере", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    buildings: [
      { code: "24F1", id: "house-10", name: "100/10 к.3", construction_phase: 1 },
      { code: "24F2", id: "house-2", name: "100/2 к.3", construction_phase: 1 },
      { code: "2K", id: "house-unaddressed", name: "Дом 2K", construction_phase: 1 },
    ],
    suggestions: [],
  }).mockResolvedValueOnce({ items: ["1", "10", "11", "12", "2", "5", "6"] }).mockResolvedValueOnce({});
  const close = vi.fn();
  render(<PremisesApplication lang="ru" onClose={close} />);
  const house = await screen.findByLabelText("Дом");
  expect(within(house).getAllByRole("option").map(item => item.textContent))
    .toEqual(["Выберите дом", "100/2 корпус 3", "100/10 корпус 3"]);
  fireEvent.change(screen.getByLabelText("Тип помещения"), { target: { value: "apartment" } });
  expect(screen.getByRole("option", { name: "Родственник" })).toHaveValue("other");
  fireEvent.change(house, { target: { value: "house-2" } });
  const numbers = within(screen.getByLabelText("Номер помещения"));
  await numbers.findByRole("option", { name: "12" });
  expect(numbers.getAllByRole("option").map(item => item.textContent))
    .toEqual(["Выберите номер", "1", "2", "5", "6", "10", "11", "12"]);
  fireEvent.change(screen.getByLabelText("Номер помещения"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Проверить анкету" }));
  expect(screen.getByText("100/2 корпус 3 квартира 5 · Собственник")).toBeVisible();
  expect(screen.queryByText(/условия обработки данных/i)).toBeNull();
  expect(screen.queryByText(/24F2/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Отправить на проверку" }));
  expect(apiFetch).toHaveBeenLastCalledWith("/v1/resident/premises/applications", expect.objectContaining({
    method: "POST", idempotencyKey: expect.any(String),
    body: { building_id: "house-2", kind: "apartment", number: "5", role: "owner" },
  }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it("отправляет заявку из реестра после проверки адреса без согласия", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    buildings: [],
    suggestions: [{ id: "room", code: "24F1", building_name: "100/4 к. 3", kind: "apartment", number: "5", role: "owner" }],
    terms: null,
  }).mockResolvedValueOnce({});
  const close = vi.fn();
  render(<PremisesApplication lang="ru" onClose={close} />);
  fireEvent.change(await screen.findByLabelText("Помещение из реестра"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Проверить анкету" }));

  expect(screen.getByText("100/4 корпус 3 квартира 5 · Собственник")).toBeVisible();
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
