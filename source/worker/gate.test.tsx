// @vitest-environment jsdom
import { vi, test, expect, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { ApplicationDetails } from "./src/cards";
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./src/api", () => ({ api }));
afterEach(() => { cleanup(); api.mockReset(); });

const card = { id: "gate", number: "ЗА-1", kind: "gate_opening", state: "in_work", version: 4,
  can_accept: false, actions: ["clarify", "result", "reject"] };
const run = (fn: () => Promise<unknown>) => void fn();

test("открытие фиксируется одним нажатием", () => {
  render(<ApplicationDetails card={card} lang="ru" busy={false} run={run} />);
  expect(screen.queryByText("Передать результат")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Открыть шлагбаум" }));
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith("/v1/access-applications/gate/actions", {
    method: "POST", body: { action: "result", text: "", gate_outcome: "opened", expected_version: 4 },
  });
});

test.each([["Запросить уточнение", "clarify"], ["Отказать", "reject"]])("%s требует пояснения", (name, action) => {
  render(<ApplicationDetails card={card} lang="ru" busy={false} run={run} />);
  fireEvent.click(screen.getByRole("button", { name }));
  const input = screen.getByRole("textbox");
  expect(input.hasAttribute("required")).toBe(true);
  expect(api).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "У въезда нет машины" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  expect(api).toHaveBeenCalledWith("/v1/access-applications/gate/actions", {
    method: "POST", body: { action, text: "У въезда нет машины", expected_version: 4 },
  });
});

test("после открытия видна отметка, повторная отправка недоступна", () => {
  render(<ApplicationDetails card={{ ...card, state: "closed", actions: [],
    messages: [{ id: "result", text: "", gate_opened_at: "2026-12-19T10:00:00Z" }] }}
    lang="ru" busy={false} run={run} />);
  expect(screen.getByText(/Шлагбаум открыт/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Открыть шлагбаум" })).toBeNull();
});

test("для постоянного проезда остаётся передача результата", () => {
  render(<ApplicationDetails card={{ ...card, kind: "permanent_vehicle", actions: ["result"] }}
    lang="ru" busy={false} run={run} />);
  fireEvent.click(screen.getByRole("button", { name: "Передать результат" }));
  expect(screen.getByRole("textbox").hasAttribute("required")).toBe(true);
  expect(api).not.toHaveBeenCalled();
});
