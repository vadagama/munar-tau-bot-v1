import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PremisesApplication } from "../../../resident/src/premises-application";
import { apiFetch } from "../lib/api";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(cleanup);

it("REG-11: упорядочивает дома и помещения даже при строковой сортировке на сервере", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    buildings: ["10", "2"].map(code => ({ code, id: "house-" + code, construction_phase: 1 })),
    suggestions: [], terms: null,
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
