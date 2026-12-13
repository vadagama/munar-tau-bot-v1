import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../lib/api";
import { AccessApplicationsPage } from "./access-applications";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });

it("показывает дату подачи по Алматы, текущее назначение и действия из карточки", async () => {
  const application = {
    id: "gate-1", number: "ЗА-1", kind: "gate_opening", state: "in_work",
    submitted_at: "2026-12-12T20:38:00Z", assignee_name: "Дежурный двора",
  };
  let card = {
    ...application, version: 4, files: [{ id: "file", filename: "Трек.png", status: "complete" }], messages: [] as { id: string; author_name: string; text: string; created_at: string }[], actions: ["message", "result"],
  };
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    switch (path) {
      case "/v1/access-applications":
        return { items: [
          application,
          { ...application, id: "gate-2", number: "ЗА-2", assignee_name: null },
          { ...application, id: "gate-3", number: "ЗА-3", assignee_name: undefined, submitted_at: undefined },
        ], has_more: false };
      case "/v1/access-applications/gate-1":
        return card;
      case "/v1/access-applications/gate-1/actions":
        expect(options).toMatchObject({
          method: "POST", body: { action: "message", text: "Машина у въезда", expected_version: 4 },
        });
        card = { ...card, messages: [{ id: "message-1", author_name: "Дежурный двора", text: "Машина у въезда", created_at: application.submitted_at }] };
        return {};
      default: throw new Error(path);
    }
  });

  render(<MemoryRouter initialEntries={["/access-applications"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/access-applications/:id?" element={<AccessApplicationsPage />} /></Routes>
  </MemoryRouter>);

  const row = await screen.findByRole("row", { name: /ЗА-1/ });
  expect(within(row).getByText("Дежурный двора")).toBeInTheDocument();
  expect(within(row).getByText("13.12.2026, 01:38")).toBeInTheDocument();
  expect(within(screen.getByRole("row", { name: /ЗА-2/ })).getByText("Не назначен")).toBeInTheDocument();
  const legacyRow = screen.getByRole("row", { name: /ЗА-3/ });
  expect(within(legacyRow).queryByText("Не назначен")).toBeNull();
  expect(within(legacyRow).getAllByText("—")).toHaveLength(3);
  fireEvent.click(within(row).getByRole("button", { name: "ЗА-1" }));

  const drawer = await screen.findByRole("dialog", { name: /ЗА-1/ });
  const process = within(drawer).getByRole("region", { name: "Сейчас по процессу" });
  expect(within(process).getByText("Исполнитель: Дежурный двора")).toBeInTheDocument();
  expect(within(process).getByRole("button", { name: "Передать результат" })).toBeEnabled();
  expect(within(process).queryByRole("button", { name: "Переназначить" })).toBeNull();

  expect(within(drawer).getByRole("button", { name: "Открыть фото Трек.png" })).toBeEnabled();

  const thread = within(drawer).getByRole("region", { name: "Переписка" });
  fireEvent.click(within(thread).getByRole("button", { name: "Написать" }));
  const editor = within(drawer).getByRole("region", { name: "Написать" });
  const send = within(editor).getByRole("button", { name: "Отправить" });
  expect(send).toBeDisabled();
  fireEvent.change(within(editor).getByRole("textbox", { name: "Сообщение или причина" }), { target: { value: "Машина у въезда" } });
  fireEvent.click(send);
  const messages = await within(drawer).findByRole("list", { name: "Сообщения заявки" });
  expect(within(messages).getByText("Машина у въезда")).toBeInTheDocument();
});

it("подставляет время открытия в Алматы за выбранное число минут или часов", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T19:09:54Z"));
  const card = {
    id: "gate-1", number: "ЗА-1", kind: "gate_opening", state: "in_work",
    version: 4, files: [], messages: [], actions: ["result"],
  };
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/actions")) return {};
    return path.endsWith(card.id) ? card : { items: [], has_more: false };
  });

  render(<MemoryRouter initialEntries={["/access-applications/gate-1"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/access-applications/:id?" element={<AccessApplicationsPage />} /></Routes>
  </MemoryRouter>);

  fireEvent.click(await screen.findByRole("button", { name: "Передать результат" }));
  const editor = screen.getByRole("region", { name: "Передать результат" });
  fireEvent.mouseDown(within(editor).getByRole("combobox", { name: "Результат открытия" }));
  fireEvent.click(screen.getByText("Открыт", { selector: ".field-select-item-option-content" }));

  const input = within(editor).getByRole("textbox", { name: "Время открытия по Алматы" });
  const presets = within(editor).getByRole("group", { name: "Быстрый выбор времени открытия" });
  const cases = [
    ["Сейчас", "13.12.2026 00:09"], ["5 мин", "13.12.2026 00:04"],
    ["10 мин", "12.12.2026 23:59"], ["15 мин", "12.12.2026 23:54"],
    ["30 мин", "12.12.2026 23:39"], ["Час", "12.12.2026 23:09"],
    ["2 часа", "12.12.2026 22:09"], ["3 часа", "12.12.2026 21:09"],
  ];
  for (const [label, value] of cases) {
    fireEvent.click(within(presets).getByRole("button", { name: label }));
    expect(input).toHaveValue(value);
  }
  expect(apiFetch).not.toHaveBeenCalledWith("/v1/access-applications/gate-1/actions", expect.anything());
  fireEvent.click(within(editor).getByRole("button", { name: "Передать результат" }));
  expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/gate-1/actions", expect.objectContaining({
    body: { action: "result", text: "", gate_outcome: "opened", gate_opened_at: "2026-12-12T21:09:00+05:00", expected_version: 4 },
  }));
  await screen.findByRole("region", { name: "Сейчас по процессу" });
});
