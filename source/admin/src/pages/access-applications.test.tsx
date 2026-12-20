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
    submitted_at: "2026-12-12T20:38:00Z", assignee_name: "Дежурный двора", author_name: "Иван Петров",
    processing_due_at: "2026-12-13T02:15:00Z",
  };
  let card = {
    ...application, version: 4, files: [{ id: "file", filename: "Трек.png", status: "complete" }], messages: [] as { id: string; author_name: string; text: string; created_at: string }[], actions: ["message", "result"],
  };
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    switch (path) {
      case "/v1/access-applications/building-options":
        return { items: [] };
      case "/v1/access-applications":
        return { items: [
          application,
          { ...application, id: "gate-2", number: "ЗА-2", assignee_name: null },
          { ...application, id: "gate-3", number: "ЗА-3", assignee_name: undefined, submitted_at: undefined, processing_due_at: undefined, author_name: undefined },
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
  expect(within(row).queryByText("13.12.2026, 07:15")).toBeNull();
  expect(within(row).getByText("Иван Петров")).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: /Время обработки заявки/ })).toBeInTheDocument();
  expect(within(screen.getByRole("row", { name: /ЗА-2/ })).getByText("Не назначен")).toBeInTheDocument();
  const legacyRow = screen.getByRole("row", { name: /ЗА-3/ });
  expect(within(legacyRow).queryByText("Не назначен")).toBeNull();
  expect(within(legacyRow).getAllByText("—")).toHaveLength(5);
  fireEvent.click(within(row).getByRole("button", { name: "ЗА-1" }));

  const drawer = await screen.findByRole("dialog", { name: /ЗА-1/ });
  const process = within(drawer).getByRole("region", { name: "Сейчас по процессу" });
  expect(within(process).getByText("Исполнитель: Дежурный двора")).toBeInTheDocument();
  expect(within(process).getByText(/Срок обработки/)).toBeInTheDocument();
  expect(within(process).getByRole("button", { name: "Открыть шлагбаум" })).toBeEnabled();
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

it("закрывает заявку одним нажатием без редактора результата", async () => {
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

  fireEvent.click(await screen.findByRole("button", { name: "Открыть шлагбаум" }));
  expect(screen.queryByText("Передать результат")).toBeNull();
  expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications/gate-1/actions", expect.objectContaining({
    body: { action: "result", text: "", gate_outcome: "opened", expected_version: 4 },
  }));
  await screen.findByRole("region", { name: "Сейчас по процессу" });
});

it("показывает фактическое время в архиве и передаёт фильтры в запрос списка", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path.endsWith("/building-options")) return { items: [{ id: "building", name: "Дом 7" }] };
    return { items: options?.query?.archive === "true" ? [
      { id: "done", number: "ЗА-5", kind: "cleaning", state: "closed", author_name: "Иван Петров", processing_seconds: 95400 },
    ] : [], has_more: false };
  });
  render(<MemoryRouter><AccessApplicationsPage /></MemoryRouter>);

  fireEvent.click(screen.getByText("Архив", { exact: true }));
  const row = await screen.findByRole("row", { name: /ЗА-5/ });
  expect(within(row).getByText("1 д 2 ч 30 мин")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Колонки" })).toBeInTheDocument();
  const field = screen.getByRole("searchbox", { name: "Поиск заявок" });
  fireEvent.change(field, { target: { value: "Иван" } });
  fireEvent.click(screen.getByRole("button", { name: "Найти" }));
  async function choose(label: string, option: string) {
    fireEvent.mouseDown(screen.getByLabelText(label, { selector: "input" }));
    fireEvent.click(await screen.findByText(option, { selector: ".field-select-item-option-content" }));
  }
  await choose("Фильтр по зданию", "Дом 7");
  await choose("Статус заявки", "Закрыта");
  fireEvent.change(screen.getByLabelText("Дата регистрации с"), { target: { value: "2026-12-12" } });
  expect(apiFetch).toHaveBeenLastCalledWith("/v1/access-applications", { query: {
    archive: "true", page: "0", search: "Иван", building_id: "building", state: "closed", from: "2026-12-12", to: undefined,
  } });
  expect(await screen.findByText("1 д 2 ч 30 мин")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Колонки" }));
  const initiator = await screen.findByRole("checkbox", { name: "Инициатор" });
  expect(initiator).toBeChecked();
  fireEvent.click(initiator);
  expect(screen.queryByRole("columnheader", { name: /Инициатор/ })).toBeNull();
  fireEvent.click(initiator);
  expect(screen.getByRole("columnheader", { name: /Инициатор/ })).toBeInTheDocument();
});

it("загружает активные и архивные заявки за часы, выбранные на главной", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [], has_more: false });
  render(<MemoryRouter initialEntries={["/access-applications?archive=all&from=2026-12-19&to=2026-12-19&hour=18"]}>
    <AccessApplicationsPage />
  </MemoryRouter>);
  expect(screen.getByRole("radio", { name: "Все" })).toBeChecked();
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/access-applications", {
    query: expect.objectContaining({ archive: "all", from: "2026-12-19", to: "2026-12-19", hour: "18" }),
  }));
});
