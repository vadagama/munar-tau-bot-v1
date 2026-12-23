import { MemoryRouter, Route, Routes } from "react-router-dom";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RegistryPage } from "./registry";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { PAGE_REFRESH_EVENT } from "@munar/client/use-page-refresh";

vi.mock("@munar/client/api", async importOriginal => ({
  ...await importOriginal<typeof import("@munar/client/api")>(),
  apiFetch: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("восстановление Telegram — самостоятельная форма в шторке с отменой", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({
    items: path === "/v1/registry/persons"
      ? [{ id: "person", full_name: "Иван Петров", phone_e164: "+77010000000" }]
      : [],
 }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Восстановить Telegram" }));
  const field = await screen.findByLabelText("Как проверены личность и новый Telegram-аккаунт");
  const drawer = screen.getByRole("dialog");
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  // Для отдельной формы важно и размещение: одна Modal здесь тоже была бы одним dialog.
  expect(field.closest(".ui-dialog-body")).not.toBeNull();
  expect(within(drawer).getByLabelText("Анкета с нового Telegram")).toBeInTheDocument();
  expect(within(drawer).getByText(/Прежняя привязка и все прежние сеансы/)).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: "Отмена" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(vi.mocked(apiFetch).mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
});

it("помещения не содержат вкладку людей", () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [] });
  render(<MemoryRouter><RegistryPage /></MemoryRouter>);
  expect(screen.queryByRole("tab", { name: "Лица" })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Жители" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Импорт и экспорт" })).toBeNull();
});

it.each([
  ["100/2 корпус 1, квартира 25", "Номер", "25"],
  ["Иван Петров", "ФИО", "Иван Петров"],
])("привязки: ссылка «%s» открывает конкретную запись", async (link, field, value) => {
  const resident = { id: "resident", full_name: "Иван Петров" };
  const premises = { id: "room", building_id: "building", kind: "apartment", number: "25" };
  const registry: Record<string, unknown[]> = {
    buildings: [{ id: "building", name: "100/2 к.1" }],
    premises: [premises],
    persons: [resident],
    connections: [{ ...premises, id: "connection", premises_id: premises.id, person_id: resident.id, full_name: resident.full_name }],
  };
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: registry[path.split("/").at(-1) ?? ""] ?? [] }));
  render(<MemoryRouter initialEntries={["/registry/connections"]}>
    <Routes>
      <Route path="/registry/connections" element={<RegistryPage key="connections" section="connections" />} />
      <Route path="/registry/premises" element={<RegistryPage key="premises" section="premises" />} />
      <Route path="/users/residents" element={<RegistryPage key="residents" users="residents" />} />
    </Routes>
  </MemoryRouter>);
  const record = await screen.findByRole("link", { name: link });
  expect(screen.getByRole("columnheader", { name: "Помещение" })).toBeInTheDocument();
  for (const name of ["Здание", "Тип", "Номер"]) expect(screen.queryByRole("columnheader", { name })).toBeNull();
  fireEvent.click(record);
  expect(await screen.findByLabelText(field, { selector: "input" })).toHaveValue(value);
});

it("жители не включают пользователей с действующими служебными назначениями", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [
    { id: "resident", full_name: "Житель", staff_roles: [] },
    { id: "staff", full_name: "Председатель-житель", staff_roles: ["chairman"] },
  ] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("Житель", { selector: "td" })).toBeInTheDocument();
  expect(screen.queryByText("Председатель-житель")).toBeNull();
});

it("загружает жителей, если сервер ещё не поддерживает краткий список зданий", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/registry/building-options") {
      throw new ApiClientError("NOT_FOUND", "Маршрут не найден", 404);
    }
    return { items: path === "/v1/registry/persons" ? [{ id: "resident", full_name: "Иван Петров" }] : [] };
  });
  render(<MemoryRouter><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("Иван Петров", { selector: "td" })).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith("/v1/registry/buildings");
  expect(screen.queryByText("Маршрут не найден")).toBeNull();
});

it("жители: после 429 показывает ошибку загрузки и восстанавливает реестр при обновлении", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.mocked(apiFetch).mockRejectedValueOnce(new ApiClientError("RATE_LIMITED", "Превышен лимит запросов", 429))
    .mockImplementation(async path => ({
      items: path.endsWith("/persons") ? [{ id: "resident", full_name: "Иван Петров" }] : [],
    }));
  render(<MemoryRouter><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("Слишком много запросов к кабинету. Реестр обновится автоматически.")).toBeInTheDocument();
  expect(screen.getByText("Не удалось загрузить записи")).toBeInTheDocument();
  expect(screen.queryByText("Записей пока нет")).toBeNull();
  window.dispatchEvent(new Event(PAGE_REFRESH_EVENT));
  expect(await screen.findByText("Иван Петров", { selector: "td" })).toBeInTheDocument();
});

it("сотрудники загружаются отдельно, включая сотрудников без помещения", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/staff")
    ? [{ id: "staff", full_name: "Сотрудник без квартиры", staff_roles: ["executor"] }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="staff" /></MemoryRouter>);
  expect(await screen.findByText("Сотрудник без квартиры")).toBeInTheDocument();
  expect(screen.getByText("Исполнитель")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Добавить запись" })).toBeNull();
});

it("Telegram-имя в таблицах жителей и сотрудников, поиск по нему работает", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/staff")
    ? [{ id: "staff-1", full_name: "Олег Краснов", phone_e164: "+77777771667", telegram_username: "oleg_san_krasnov", staff_roles: ["administrator"] }]
    : path.endsWith("/persons")
      ? [{ id: "p-1", full_name: "Житель Безымянный", phone_e164: "+77771165605", telegram_username: "w84gr8", staff_roles: [] }]
      : [] }));
  // Жители: колонка Telegram — кликабельное имя, поиск по нему.
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  const residentLink = await screen.findByRole("link", { name: "@w84gr8" });
  expect(residentLink).toHaveAttribute("href", "https://t.me/w84gr8");
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск жителей" }), { target: { value: "@w84" } });
  expect(screen.getByText("Житель Безымянный")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Поиск жителей" }), { target: { value: "нет такого" } });
  expect(screen.getByText("По выбранным условиям ничего не найдено")).toBeInTheDocument();
  cleanup();
  // Сотрудники: отдельный поиск, находит и по Telegram, и по роли.
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="staff" /></MemoryRouter>);
  const staffLink = await screen.findByRole("link", { name: "@oleg_san_krasnov" });
  expect(staffLink).toHaveAttribute("href", "https://t.me/oleg_san_krasnov");
  const staffSearch = screen.getByRole("searchbox", { name: "Поиск сотрудников" });
  fireEvent.change(staffSearch, { target: { value: "oleg_san" } });
  expect(screen.getByText("Олег Краснов")).toBeInTheDocument();
  fireEvent.change(staffSearch, { target: { value: "администратор" } });
  expect(screen.getByText("Олег Краснов")).toBeInTheDocument();
  fireEvent.change(staffSearch, { target: { value: "исполнитель" } });
  expect(screen.getByText("По выбранным условиям ничего не найдено")).toBeInTheDocument();
});

const constructionPhases = [1, 2, 3, 4, 5].map(id => ({ id, name: `${id}-я очередь` }));

it("фильтрует здания по очереди, отсутствию очереди и возвращает все", async () => {
  const buildings = [
    { id: "b1", code: "ДОМ-1", name: "ДОМ-1", construction_phase: 1 },
    { id: "b2", code: "ДОМ-2", name: "ДОМ-2", construction_phase: 2 },
    { id: "b3", code: "ДОМ-3", name: "ДОМ-3", construction_phase: null },
  ];
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/buildings") ? buildings : path.endsWith("/phases") ? constructionPhases : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="buildings" /></MemoryRouter>);
  expect(await screen.findByText("ДОМ-3")).toBeInTheDocument();
  const select = screen.getByRole("combobox", { name: "Фильтр по очереди строительства" });
  fireEvent.mouseDown(select);
  fireEvent.click(await screen.findByText("2-я очередь", { selector: ".field-select-item-option-content" }));
  expect(screen.getByText("ДОМ-2")).toBeInTheDocument();
  expect(screen.queryByText("ДОМ-1")).toBeNull();
  expect(screen.queryByText("ДОМ-3")).toBeNull();
  fireEvent.mouseDown(select);
  fireEvent.click(await screen.findByText("Не указана", { selector: ".field-select-item-option-content" }));
  expect(screen.getByText("ДОМ-3")).toBeInTheDocument();
  expect(screen.queryByText("ДОМ-2")).toBeNull();
  fireEvent.mouseDown(select);
  fireEvent.click(await screen.findByText("Все очереди", { selector: ".field-select-item-option-content" }));
  expect(screen.getByText("ДОМ-1")).toBeInTheDocument();
  expect(screen.getByText("ДОМ-2")).toBeInTheDocument();
});

it("сохраняет выбранную очередь здания и явное отсутствие очереди", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/phases") ? constructionPhases : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="buildings" /></MemoryRouter>);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/phases"));
  fireEvent.click(screen.getByText("Добавить запись", {selector:"button > span"}));
  // Поля выбираются по связанной метке с selector=input: одноимённые
  // сортируемые заголовки таблицы не участвуют в поиске формы.
  const name = screen.getByLabelText("Название", {selector:"input"});
  const drawer = name.closest('[role="dialog"]')!;
  fireEvent.change(name, { target: { value: "НОВЫЙ-1" } });
  fireEvent.mouseDown(screen.getByLabelText("Очередь строительства", {selector:"input"}));
  fireEvent.click(await screen.findByText("5-я очередь", { selector: ".field-select-item-option-content" }));
  fireEvent.click(screen.getByText("Сохранить", {selector:"button > span"}));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/buildings", expect.objectContaining({
    method: "POST", body: expect.objectContaining({ name: "НОВЫЙ-1", construction_phase: 5 }),
 })));
  await waitFor(() => expect(drawer).not.toBeVisible());
  fireEvent.click(screen.getByText("Добавить запись", {selector:"button > span"}));
  fireEvent.change(screen.getByLabelText("Название", {selector:"input"}), { target: { value: "НОВЫЙ-2" } });
  fireEvent.click(screen.getByText("Сохранить", {selector:"button > span"}));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/buildings", expect.objectContaining({
    method: "POST", body: expect.objectContaining({ name: "НОВЫЙ-2", construction_phase: null }),
 })));
});

it("очистка очереди существующего здания отправляет null, фон не сбрасывает черновик", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/buildings")
    ? [{ id: "b1", code: "ДОМ-1", name: "ДОМ-1", construction_phase: 3 }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="buildings" /></MemoryRouter>);
  const editButton = await screen.findByRole("button", { name: "Изменить" });
  expect(editButton.closest("td")).toHaveAttribute("data-row-actions", "true");
  expect(editButton.textContent).toBe("");
  expect(editButton.querySelector("svg")).not.toBeNull();
  fireEvent.click(editButton);
  fireEvent.change(screen.getByLabelText("Название", {selector:"input"}), { target: { value: "ДОМ-ИЗМЕНЁН" } });
  const phase = screen.getByLabelText("Очередь строительства", {selector:"input"});
  fireEvent.mouseDown(phase.closest(".field-select")!.querySelector(".field-select-clear")!);
  fireEvent(window, new Event("cabinet:refresh-page"));
  await waitFor(() => expect(screen.getByLabelText("Название", {selector:"input"})).toHaveValue("ДОМ-ИЗМЕНЁН"));
  fireEvent.click(screen.getByText("Сохранить", {selector:"button > span"}));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/buildings/b1", expect.objectContaining({
    method: "PATCH", body: expect.objectContaining({ name: "ДОМ-ИЗМЕНЁН", construction_phase: null }),
 })));
});

it("удаление помещения: подтверждение с последствиями, DELETE и перечитывание", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/premises")
    ? [{ id: "p1", kind: "apartment", number: "1", status: "active" }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  const popover = await screen.findByRole("dialog", {name: "Удалить без возможности восстановления?"});
  expect(within(popover).getByText(/Удалятся связи, приглашения и анкеты помещения/)).toBeInTheDocument();
  expect(within(popover).getByText(/Обращения сохранятся без привязки/)).toBeInTheDocument();
  fireEvent.click(within(popover).getByRole("button", { name: "Удалить" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/premises/p1", { method: "DELETE" }));
  await waitFor(() => expect(screen.queryByRole("dialog", {name: "Удалить без возможности восстановления?"})).toBeNull());
});

it("ошибка удаления помещения видна в общей ошибке страницы", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "DELETE") throw new Error("У здания есть аварийные сигналы — удаление запрещено");
    return { items: path.endsWith("/premises") ? [{ id: "p1", kind: "apartment", number: "1" }] : [] };
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  const popover = await screen.findByRole("dialog", {name: "Удалить без возможности восстановления?"});
  fireEvent.click(within(popover).getByRole("button", { name: "Удалить" }));
  expect(await screen.findByText("У здания есть аварийные сигналы — удаление запрещено")).toBeInTheDocument();
});

it("у зданий подтверждение предупреждает о каскаде и аварийных сигналах", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/buildings")
    ? [{ id: "b1", code: "ДОМ-1", name: "ДОМ-1", construction_phase: 1 }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="buildings" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Все помещения здания")).toBeInTheDocument();
  expect(within(dialog).getByText(/недоступно при активных аварийных сигналах/)).toBeInTheDocument();
  // Подтверждение — вводом названия здания; без него кнопка недоступна.
  expect(within(dialog).getByRole("button", { name: "Удалить безвозвратно" })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Подтверждение удаления"), { target: { value: "ДОМ-1" } });
  expect(within(dialog).getByRole("button", { name: "Удалить безвозвратно" })).toBeEnabled();
});

it("жители и сотрудники без кнопки удаления", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/persons")
    ? [{ id: "n1", full_name: "Иван Петров", phone_e164: "+77010000000" }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("Иван Петров")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Удалить" })).toBeNull();
});

async function renderResidentDirectory() {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items: path.endsWith("/persons") ? [
    { id: "r1", full_name: "Анна Соколова", phone_e164: "+77011111111", registration_id: "reg-1", registration_version: 1, registration_state: "approved", registered_at: "2026-10-20T20:00:00Z", can_manage: true,
      linked_premises: [{ id: "p1", building_id: "b1", building_code: "107-1", building_name: "Улица Мира, 107/1", kind: "apartment", number: "4", role: "owner" }] },
    { id: "r2", full_name: "Борис Петров", registration_state: "pending_review", registered_at: "2026-10-19T08:00:00Z", linked_premises: [] },
    { id: "r3", full_name: "Вера Иванова", registration_state: null, registered_at: null, linked_premises: [] },
    { id: "r4", full_name: "Павел Орлов", registration_state: "registry_only", registered_at: null, linked_premises: [] },
  ] : path.endsWith("/building-options") ? [{ id: "b1", code: "107-1", name: "Улица Мира, 107/1" }] : [] }));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("Анна Соколова")).toBeInTheDocument();
}

it("жители: статус основной анкеты и адрес в привязанных помещениях", async () => {
  await renderResidentDirectory();
  expect(screen.queryByRole("columnheader", { name: /^Адрес/ })).not.toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: /Статус регистрации/ })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: /Привязанные помещения/ })).toBeInTheDocument();
  expect(screen.getByText("Улица Мира, 107/1, квартира 4")).toBeInTheDocument();
  expect(screen.getByText("Собственник")).toBeInTheDocument();
  expect(screen.getByText("Нет анкеты")).toBeInTheDocument();
});

it("жители: фильтр разделяет внесённых в реестр и зарегистрированных", async () => {
  await renderResidentDirectory();
  expect(within(screen.getByText("Павел Орлов").closest("tr")!).getByText("Внесён в реестр")).toBeInTheDocument();
  expect(within(screen.getByText("Анна Соколова").closest("tr")!).getByText("Зарегистрирован")).toBeInTheDocument();
  for (const [status, name] of [["Внесён в реестр", "Павел Орлов"], ["Зарегистрирован", "Анна Соколова"]] as const) {
    fireEvent.mouseDown(screen.getByLabelText("Статус регистрации", { selector: "input" }));
    fireEvent.click(await screen.findByText(status, { selector: ".field-select-item-option-content" }));
    expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2);
  }
});

it("жители: мобильная карточка различает реестр и регистрацию", async () => {
  const media = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    ...media(query), matches: query === "(max-width: 767px)",
  }));
  await renderResidentDirectory();
  expect(screen.getByText("Павел Орлов").closest(".mobile-summary")).toHaveTextContent("Внесён в реестр");
  expect(screen.getByText("Анна Соколова").closest(".mobile-summary")).toHaveTextContent("Зарегистрирован");
});

it("жители: показывает неподтверждённую привязку с адресом, скрывает отозванную связь", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({ items:
    path.endsWith("/persons") ? [{ id: "r1", full_name: "Анна Соколова", linked_premises: [] }] :
    path.endsWith("/connections") ? [
      { person_id: "r1", premises_id: "p1", role: "owner", status: "pending" },
      { person_id: "r1", premises_id: "p2", role: "owner", status: "revoked" },
    ] : path.endsWith("/building-options") ? [{ id: "b1" }] : path.endsWith("/premises") ? [
      { id: "p1", building_id: "b1", building_name: "100/13 к.1", kind: "apartment", number: "10" },
      { id: "p2", building_id: "b1", building_name: "100/13 к.1", kind: "apartment", number: "11" },
    ] : [] }));
  render(<MemoryRouter><RegistryPage users="residents" /></MemoryRouter>);
  expect(await screen.findByText("100/13 корпус 1, квартира 10")).toBeInTheDocument();
  expect(screen.getByText("Собственник · Не подтверждена")).toBeInTheDocument();
  expect(screen.queryByText("100/13 корпус 1, квартира 11")).not.toBeInTheDocument();
});

it("жители: автоматический поиск по ФИО, телефону, адресу и помещению", async () => {
  await renderResidentDirectory();
  const search = screen.getByLabelText("Поиск жителей");
  for (const term of ["соколова", "77011111111", "Мира", "Квартира 4"]) {
    fireEvent.change(search, { target: { value: term } });
    expect(screen.getByText("Анна Соколова")).toBeInTheDocument();
    expect(screen.queryByText("Борис Петров")).not.toBeInTheDocument();
 }
  expect(screen.queryByRole("button", { name: "Применить" })).not.toBeInTheDocument();
});

it("жители: фильтры здания и регистрации сочетаются, фильтра наличия помещений нет", async () => {
  await renderResidentDirectory();
  const choose = async (label: string, option: string) => {
    fireEvent.mouseDown(screen.getByLabelText(label, { selector: "input" }));
    fireEvent.click(await screen.findByText(option, { selector: ".field-select-item-option-content" }));
 };
  expect(screen.queryByRole("combobox", { name: "Наличие помещений" })).not.toBeInTheDocument();
  await choose("Фильтр по зданию", "Улица Мира, 107/1");
  await choose("Статус регистрации", "Зарегистрирован");
  expect(screen.getByText("Анна Соколова")).toBeInTheDocument();
  expect(screen.queryByText("Борис Петров")).not.toBeInTheDocument();
});

it("жители: период регистрации включает весь день по времени Алматы", async () => {
  await renderResidentDirectory();
  fireEvent.change(screen.getByLabelText("Период регистрации с"), { target: { value: "2026-10-21" } });
  fireEvent.change(screen.getByLabelText("Период регистрации по"), { target: { value: "2026-10-21" } });
  expect(screen.getByText("Анна Соколова")).toBeInTheDocument();
  expect(screen.queryByText("Павел Орлов")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Период регистрации с"), { target: { value: "2026-10-22" } });
  expect(screen.queryByText("Анна Соколова")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Применить" })).not.toBeInTheDocument();
});

it("жители: кнопка удаления видна только при can_manage", async () => {
  await renderResidentDirectory();
  // can_manage только у Анны: у Веры нет анкеты, у Бориса — без вычисленного флага.
  expect(screen.getAllByRole("button", { name: "Удалить" })).toHaveLength(1);
  const annaRow = screen.getByText("Анна Соколова").closest("tr");
  expect(within(annaRow!).getByRole("button", { name: "Удалить" })).toBeInTheDocument();
});

it("жители: удаление отправляет manage delete с основанием и ключом, затем перечитывает", async () => {
  await renderResidentDirectory();
  fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/Проверьте человека и основание удаления/)).toBeInTheDocument();
  expect(within(dialog).getByText(/Доступ к боту и кабинету закроется/)).toBeInTheDocument();
  // Без основания запрос не отправляется.
  fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
  expect(await within(dialog).findByText("Укажите основание")).toBeInTheDocument();
  expect(vi.mocked(apiFetch).mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
  fireEvent.change(within(dialog).getByLabelText("Основание удаления"), { target: { value: "Дубликат карточки" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registrations/reg-1/manage", expect.objectContaining({
    method: "POST", idempotencyKey: expect.any(String),
    body: { operation: "delete", expected_version: 1, reason: "Дубликат карточки" },
 })));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/registry/persons").length).toBeGreaterThan(1);
});

it("жители: ошибка удаления видна в окне удаления", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "POST") throw new Error("Анкета уже отозвана — обновите страницу");
    return { items: path.endsWith("/persons") ? [
      { id: "r1", full_name: "Анна Соколова", phone_e164: "+77011111111", registration_id: "reg-1", registration_version: 1, registration_state: "approved", registered_at: "2026-10-20T20:00:00Z", can_manage: true, linked_premises: [] },
    ] : [] };
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage users="residents" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Основание удаления"), { target: { value: "Причина" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
  expect(await within(dialog).findByText("Анкета уже отозвана — обновите страницу")).toBeInTheDocument();
});

it("помещения: поиск и фильтры работают совместно, смена условий обновляет строки", async () => {
  const premises = Array.from({length: 25}, (_, i) => ({id:`p${i}`,building_id:"b1",building_code:"107/1",number:`КВ-${i+1}`,kind:"apartment",status:"active"}));
  vi.mocked(apiFetch).mockImplementation(async path => ({items: path.endsWith("/buildings")
    ? [{id:"b1",code:"107/1",construction_phase:1}] : path.endsWith("/premises") ? premises : []}));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="premises" /></MemoryRouter>);
  expect(await screen.findByText("КВ-1")).toBeVisible();
  expect(screen.queryByText("КВ-25")).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Страницы таблицы" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Поиск объектов"), {target:{value:"КВ-1"}});
  expect(screen.getByText("КВ-1")).toBeVisible();
  expect(screen.queryByText("КВ-25")).toBeNull();
  fireEvent.mouseDown(screen.getByLabelText("Фильтр по типу помещения", {selector:"input"}));
  fireEvent.click(await screen.findByText("Кладовка", {selector:".field-select-item-option-content"}));
  expect(screen.getByText("По выбранным условиям ничего не найдено")).toBeVisible();
});

it("привязки ищутся по телефону, зданию и ФИО и фильтруются по отношению", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => ({items: path.endsWith("/buildings")
    ? [{id:"b1",code:"107/1",construction_phase:1}]
    : path.endsWith("/persons") ? [{id:"n1",full_name:"Иван Петров",phone_e164:"+77011112233"}]
    : path.endsWith("/connections") ? [{id:"c1",person_id:"n1",full_name:"Иван Петров",building_id:"b1",kind:"apartment",number:"12",role:"owner",status:"active"}] : []}));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="connections" /></MemoryRouter>);
  expect(await screen.findByRole("link", {name:"Иван Петров"})).toBeVisible();
  expect(screen.getByText("107/1, квартира 12", {selector:"td"})).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "Фильтр по очереди строительства" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Поиск объектов"), {target:{value:"1112233"}});
  expect(screen.getByRole("link", {name:"Иван Петров"})).toBeVisible();
  fireEvent.mouseDown(screen.getByLabelText("Фильтр по отношению к помещению", {selector:"input"}));
  fireEvent.click(await screen.findByText("Арендатор", {selector:".field-select-item-option-content"}));
  expect(screen.getByText("По выбранным условиям ничего не найдено")).toBeVisible();
});

it("привязки: «Отвязать» прекращает действующую связь с обязательной причиной", async () => {
  const connection = {id:"c1",person_id:"n1",full_name:"Иван Петров",building_id:"b1",building_code:"107/1",kind:"apartment",number:"12",role:"owner",status:"active",basis:"ownership",created_at:"2026-10-20T10:00:00Z"};
  vi.mocked(apiFetch).mockImplementation(async path => ({items: path.endsWith("/buildings")
    ? [{id:"b1",code:"107/1",construction_phase:1}]
    : path.endsWith("/persons") ? [{id:"n1",full_name:"Иван Петров",phone_e164:"+77011112233"}]
    : path.endsWith("/connections") ? [connection,
        {...connection, id:"c2", full_name:"Пётр Иванов", status:"revoked"}] : []}));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RegistryPage section="connections" /></MemoryRouter>);
  expect(await screen.findByRole("link", {name:"Иван Петров"})).toBeVisible();
  const archived = screen.getByRole("checkbox", { name: "Архивные" });
  expect(archived).not.toBeChecked();
  expect(screen.queryByText("Пётр Иванов")).not.toBeInTheDocument();
  fireEvent.click(archived);
  expect(archived).toBeChecked();
  expect(screen.getByText("Пётр Иванов")).toBeVisible();
  // Дата запроса инициатора и основание — по-русски (решение владельца 24.10.2026).
  expect(screen.getAllByText(/20\.10\.2026/, {selector:"td"}).length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText("Собственность", {selector:"td"}).length).toBeGreaterThanOrEqual(1);
  // Прекращённую связь не меняют — кнопка только у действующей.
  expect(screen.getAllByRole("button", {name:"Отвязать"})).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", {name:"Отвязать"}));
  const dialog = screen.getByRole("dialog");
  // Для собственника предупреждение о зависимых связях.
  expect(within(dialog).getByText(/подтверждённые этим собственником/)).toBeInTheDocument();
  // Без причины отправка невозможна.
  fireEvent.click(within(dialog).getByRole("button", {name:"Отвязать"}));
  expect(vi.mocked(apiFetch).mock.calls.some(([,opts]) => opts?.method === "PATCH")).toBe(false);
  fireEvent.change(within(dialog).getByLabelText("Причина отвязки"), {target:{value:"Продал квартиру"}});
  fireEvent.click(within(dialog).getByRole("button", {name:"Отвязать"}));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const call = vi.mocked(apiFetch).mock.calls.find(([path]) => path === "/v1/registry/connections/c1");
  expect(call?.[1]).toMatchObject({method:"PATCH", body:{status:"revoked", revoked_reason:"Продал квартиру"}});
});
