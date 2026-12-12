import { MemoryRouter } from "react-router-dom";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RequestsPage } from "./requests";
import { apiFetch } from "../lib/api";
import { findButton as findSharedButton } from "../test/buttons";
const testIdentity = vi.hoisted(() => ({ roles: [] as string[] }));
vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock(
  "../lib/identity",
  () => ({
    useCabinetIdentity: () => ({
      identity: { me: { person: { id: "author" } } },
      roles: testIdentity.roles,
 }),
 }),
);
beforeEach(() => {
  localStorage.clear();
  testIdentity.roles = [];

});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
// Short actions keep a disabled opener visible; submission must select the
// one enabled button, so the shared helper is called with { enabled: true }.
const conversation = () => within(screen.getByRole("region", { name: "Переписка" }));
async function findButton(name: string, enabled = false) {
  return findSharedButton(name, screen, { enabled });
}
async function findPublicReply() {
  return within(await screen.findByRole("region", { name: "Переписка" })).findByText("Публичный ответ");
}
function setup(manager = false) {
  const row = {
    id: "r",
    number: "З-26-00001",
    state: "awaiting_confirmation",
    author_person_id: "author",
    kind: "question",
    description: "Вопрос жителя",
    source: "bot",
    can_manage: manager,
    confirmation_version: 2,
    version: 4,
    participants: [],
    attachments: [],
    log: [],
    confirmation: { payload: { summary: "Ответ жителю" } },
    messages: [
      {
        id: "m",
        channel: "resident",
        text: "Публичный ответ",
        created_at: "2026-10-17T00:00:00Z",
 },
      ...(manager
        ? [{
          id: "i",
          channel: "internal",
          text: "Внутреннее обсуждение",
          created_at: "2026-10-17T00:00:00Z",
 }]
        : []),
    ],
 };
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path === "/v1/requests" || path === "/v1/requests/search") {
      return { items: [row] };
 }
    if (path === "/v1/requests/r") return row;
    if (path === "/v1/requests/context") return { premises: [], buildings: [] };
    return { items: [] };
 });
  return row;
}
it(
  "автор видит только канал Жителю и подтверждает конкретную версию",
  async () => {
    setup();
    render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
    fireEvent.click(await findButton("З-26-00001"));
    expect(await findPublicReply()).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Внутреннее" })).not
      .toBeInTheDocument();
    fireEvent.click(
      await findButton("Подтвердить результат", true),
    );
    expect(await screen.findByText(/Подтверждаете результат версии 2/))
      .toBeInTheDocument();
    fireEvent.click(
      await findButton("Подтвердить результат", true),
    );
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/v1/requests/r/transitions",
        expect.objectContaining({
          method: "POST",
          body: expect.objectContaining({
            action: "confirm_result",
            expected_version: 4,
            payload: expect.objectContaining({ confirmation_version: 2 }),
 }),
 }),
      )
    );
 },
  15000,
);
it("показывает новые сообщения жителю над старыми", async () => {
  const row = setup(true);
  row.messages.push({ id: "latest", channel: "resident", text: "Новый ответ", created_at: "2026-10-17T00:01:00Z" });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const thread = within(await screen.findByRole("region", { name: "Переписка" }));
  expect(thread.getAllByRole("listitem")[0]).toHaveTextContent("Новый ответ");
});

it("служебный канал явно помечен перед отправкой", async () => {
  setup(true);
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await screen.findByRole("tab", { name: "Внутреннее" }));
  expect(screen.getByText("Внутреннее сообщение: житель его не увидит"))
    .toBeInTheDocument();
  expect(conversation().getByText("Внутреннее обсуждение")).toBeInTheDocument();
  expect(await findButton("Отправить"))
    .toBeDisabled();
}, 15000);
it("черновик внутреннего сообщения не переносится в канал жителя", async () => {
  setup(true);
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await screen.findByRole("tab", { name: "Внутреннее" }));
  fireEvent.change(screen.getByLabelText("Текст сообщения"), {
    target: { value: "Служебный черновик" },
 });
  fireEvent.click(screen.getByRole("tab", { name: "Жителю" }));
  expect(screen.getByLabelText("Текст сообщения")).toHaveValue("");
  fireEvent.click(screen.getByRole("tab", { name: "Внутреннее" }));
  expect(screen.getByLabelText("Текст сообщения")).toHaveValue(
    "Служебный черновик",
  );
}, 15000);
it("бывший автор сохраняет чтение истории без кнопок изменения", async () => {
  const row = setup();
  Object.assign(row, {
    can_share: false,
    can_act_as_author: false,
    can_comment: false,
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  expect(await screen.findByRole("button", { name: "Закрыть карточку" }))
    .toBeInTheDocument();
  expect(screen.queryByText("Подтвердить результат", { selector: "button > span" })).not
    .toBeInTheDocument();
  expect(screen.getByLabelText("Текст сообщения")).toBeDisabled();
}, 15000);
it("ошибка доступа не показывает старую карточку", async () => {
  setup();
  vi.mocked(apiFetch).mockRejectedValue(new Error("Объект не найден"));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  expect(await screen.findByText("Объект не найден")).toBeInTheDocument();
  expect(screen.queryByText("Вопрос жителя")).not.toBeInTheDocument();
});
it("доска обращений показывает автора в карточке и открывает обращение", async () => {
  const row = setup();
  Object.assign(row, {
    author_name: "Петров Пётр Петрович",
    created_at: "2026-10-17T08:00:00Z",
    open_at: "2026-10-18T07:30:00Z",
    first_response_due_at: "2026-10-19T07:30:00Z",
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("radio", { name: "Доска" }));
  // Колонка по статусу строки и карточка с номером на доске.
  expect(await screen.findByText("Ожидает подтверждения")).toBeInTheDocument();
  expect(screen.getByText("Вопрос жителя")).toBeInTheDocument();
  expect(screen.getByText("Инициатор: Петров Пётр Петрович")).toBeInTheDocument();
  expect(screen.queryByText("Вопрос", { exact: true })).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Вопрос" })).toBeInTheDocument();
  expect(screen.getByText("18.10.2026, 12:30")).toBeInTheDocument();
  expect(screen.queryByText(/Первый ответ до/)).toBeNull();
  fireEvent.click(screen.getByText("З-26-00001"));
  expect(await findPublicReply()).toBeInTheDocument();
}, 15000);

it("подтверждение результата раскрывается в исходной карточке и отменяется без запроса", async () => {
  setup();
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findPublicReply();
  const drawer = screen.getByRole("dialog");
  const callsBeforeAction = vi.mocked(apiFetch).mock.calls.length;
  fireEvent.click(within(drawer).getByRole("button", { name: "Подтвердить результат" }));
  await screen.findByText(/Подтверждаете результат версии 2/);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(within(drawer).queryByRole("region", { name: "Переписка" })).not.toBeInTheDocument();
  expect(within(drawer).getByText(/Подтверждаете результат версии 2/)).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: "Отмена" }));
  expect(within(drawer).queryByText(/Подтверждаете результат версии 2/)).toBeNull();
  expect(conversation().getByText("Публичный ответ")).toBeInTheDocument();
  expect(vi.mocked(apiFetch).mock.calls.slice(callsBeforeAction).some(([,opts]) => opts?.method === "POST")).toBe(false);
}, 15000);

it("форма действия скрывает отправку сообщения и сохраняет его черновик", async () => {
  setup();
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const text = await screen.findByLabelText("Текст сообщения");
  fireEvent.change(text, { target: { value: "Сохранить черновик сообщения" } });
  const send = await findButton("Отправить");
  expect(send).toBeEnabled();
  fireEvent.click(await findButton("Подтвердить результат"));
  expect(text).not.toBeInTheDocument();
  expect(send).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Отмена", { selector: "button > span" }));
  const restored = await screen.findByLabelText("Текст сообщения");
  expect(restored).toBeEnabled();
  expect(restored).toHaveValue("Сохранить черновик сообщения");
});

it("в списке видна дата регистрации, срок скрыт по умолчанию", async () => {
  const row = setup();
  Object.assign(row, {
    created_at: "2026-10-17T08:00:00Z",
    open_at: "2026-10-18T07:30:00Z",
    first_response_due_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  expect(await screen.findByRole("columnheader", { name: "Дата регистрации" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "18.10.2026, 12:30" })).toBeInTheDocument();
  // Срок скрыт по умолчанию (defaultHidden); включение панелью колонок — общее поведение ConfigurableTable.
  expect(screen.queryByRole("columnheader", { name: "Срок" })).not.toBeInTheDocument();
});

it("на телефоне в записи показывается дата регистрации без срока", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({ matches: query === "(max-width: 767px)", media: query,
    onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: () => false }));
  const row = setup();
  Object.assign(row, {
    created_at: "2026-10-17T08:00:00Z",
    open_at: "2026-10-18T07:30:00Z",
    first_response_due_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  expect(await screen.findByText("Дата регистрации: 18.10.2026, 12:30")).toBeInTheDocument();
  expect(screen.queryByText(/Первый ответ до/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Срок/)).not.toBeInTheDocument();
}, 15000);

it("фильтр здания отправляет выбранное здание и сбрасывается на все здания", async () => {
  setup();
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path === "/v1/requests/context") {
      return { premises: [], buildings: [{ id: "b1", name: "Дом 1" }] };
 }
    return { items: [] };
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  const filter = screen.getByRole("combobox", { name: "Фильтр по зданию" });
  fireEvent.mouseDown(filter);
  fireEvent.click(await screen.findByText("Дом 1", { selector: ".field-select-item-option-content" }));
  await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith(
    "/v1/requests/search",
    expect.objectContaining({ body: expect.objectContaining({ building_id: "b1" }) }),
  ));
  fireEvent.mouseDown(filter.closest(".field-select")!.querySelector(".field-select-clear")!);
  await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith(
    "/v1/requests/search",
    expect.objectContaining({ body: expect.objectContaining({ building_id: undefined }) }),
  ));
});

it("карточка группирует информацию и показывает просрочку сверху, журнал доставки снизу", async () => {
  const row = setup(true);
  Object.assign(row, {
    overdue_since: "2020-01-01T00:00:00Z",
    first_response_due_at: "2020-01-01T00:00:00Z",
    delivery_failures: [
      { id: "f1", last_error: "DELIVERY_FAILED" },
      { id: "f2", last_error: "DELIVERY_FAILED" },
    ],
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findPublicReply();
  const dialog = screen.getByRole("dialog");
  const information = within(dialog).getByRole("region", { name: "Информация об обращении" });
  expect(within(dialog).queryByRole("region", { name: "Свойства обращения" })).toBeNull();
  expect(within(information).getByRole("button", { name: "Исправить место" })).toBeInTheDocument();
  expect(within(information).getByRole("combobox", { name: "Срочность обращения" })).toBeInTheDocument();
  expect(within(information).getByRole("combobox", { name: "Техническая категория" })).toBeInTheDocument();
  expect(within(information).getByRole("combobox", { name: "Вид обращения" })).toBeInTheDocument();
  const process = within(dialog).getByRole("region", { name: "Действия по процессу" });
  const conversation = within(dialog).getByRole("region", { name: "Переписка" });
  const history = within(information).getByRole("region", { name: "Хронология обращения" });
  expect(within(dialog).queryByRole("region", { name: "История состояний" })).not.toBeInTheDocument();
  const warning = within(dialog).getByRole("alert", { name: "Просрочка обращения" });
  expect(warning).toHaveTextContent("Обращение просрочено");
  const delivery = within(dialog).getByRole("link", { name: "Открыть журнал доставки" });
  expect(delivery).toHaveAttribute("href", "/notifications/failures");
  const blocks = [warning, process, information, history, conversation, delivery];
  blocks.slice(1).forEach((block, index) => {
    expect(blocks[index]!.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 });
  expect(within(dialog).queryByText("Доставка не удалась")).toBeNull();
  expect(within(conversation).getByRole("tab", { name: "Внутреннее" })).toBeInTheDocument();
});

it("скрывает сообщение и восстанавливает его видимость из той же строки переписки", async () => {
  const row = setup(true);
  const fetchDefault = vi.mocked(apiFetch).getMockImplementation()!;
  const entry = Object.assign(row.messages[0]!, { restricted_at: null as string | null });
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/r/messages/m/restrict") {
      entry.restricted_at = "2026-10-18T00:00:00Z";
      return { restricted: true };
    }
    if (path === "/v1/requests/r/messages/m/restore") {
      entry.restricted_at = null;
      return { restricted: false };
    }
    const response = await fetchDefault(path, options);
    return path === "/v1/requests/r" ? { ...row } : response;
  });
  render(<MemoryRouter initialEntries={["/requests"]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findPublicReply();
  const messageRow = () => within(conversation().getByText("Публичный ответ").closest("li")!);
  fireEvent.click(messageRow().getByRole("button", { name: "Скрыть" }));
  const hide = await screen.findByRole("region", { name: "Скрыть сообщение" });
  fireEvent.click(within(hide).getByRole("button", { name: "Скрыть" }));
  await screen.findByText("Скрыто");
  fireEvent.click(messageRow().getByRole("button", { name: "Показать" }));
  const show = await screen.findByRole("region", { name: "Показать сообщение" });
  fireEvent.click(within(show).getByRole("button", { name: "Показать" }));
  await waitFor(() => expect(messageRow().queryByText("Скрыто")).not.toBeInTheDocument());
  expect(messageRow().getByRole("button", { name: "Скрыть" })).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r/messages/m/restore", { method: "POST", body: {} });
});

it("показывает инициатора, подпись сообщения и авторов обоих каналов курсивом", async () => {
  const row = setup(true);
  Object.assign(row, { author_name: "Петров Пётр Петрович" });
  Object.assign(row.messages[0]!, { author_name: "Иванов Иван Андреевич" });
  Object.assign(row.messages[1]!, { author_name: "Сидоров Сергей Сергеевич" });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findPublicReply();
  const dialog = screen.getByRole("dialog");
  const info = within(dialog).getByRole("region", { name: "Информация об обращении" });
  const initiator = within(info).getByText("Инициатор");
  expect(within(info).queryByText("Подтверждение")).not.toBeInTheDocument();
  expect(initiator.nextElementSibling).toHaveTextContent("Петров Пётр Петрович");
  const message = within(info).getByRole("region", { name: "Текст обращения жителя" });
  expect(message.compareDocumentPosition(initiator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(message).getByText("«Вопрос жителя»")).toBeInTheDocument();
  expect(within(message).queryByText("Текст обращения жителя:")).not.toBeInTheDocument();
  expect(conversation().getByText("Иванов Иван Андреевич").closest("em")).not.toBeNull();
  const send = within(dialog).getByRole("button", { name: "Отправить" });
  const attach = within(dialog).getByRole("button", { name: "Добавить файл" });
  expect(send.compareDocumentPosition(attach) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("tab", { name: "Внутреннее" }));
  expect(conversation().getByText("Сидоров Сергей Сергеевич").closest("em")).not.toBeNull();
});

it("прошлая задержка ответа не показывает предупреждение о текущей просрочке", async () => {
  const row = setup(true);
  Object.assign(row, {
    overdue_since: "2020-01-01T00:00:00Z",
    first_response_due_at: "2020-01-01T00:00:00Z",
    first_response_at: "2020-01-01T00:26:00Z",
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findPublicReply();
  expect(within(screen.getByRole("dialog")).queryByRole("alert", { name: "Просрочка обращения" })).toBeNull();
});

it("запрос уточнения требует только вопрос и сохраняет его как пояснение перехода", async () => {
  const row = setup(true);
  row.state = "reviewing";
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Запросить уточнение", true));
  expect(screen.queryByLabelText("Причина / пояснение")).not.toBeInTheDocument();
  const question = await screen.findByLabelText("Конкретный вопрос");
  fireEvent.change(question, { target: { value: "Уточните номер подъезда" } });
  fireEvent.click(await findButton("Запросить уточнение", true));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
    "/v1/requests/r/transitions",
    expect.objectContaining({ body: expect.objectContaining({
      action: "ask_clarification",
      reason: "Уточните номер подъезда",
      payload: expect.objectContaining({ question: "Уточните номер подъезда" }),
 }) }),
  ));
});

it("исправление места показывает дом перед помещением", async () => {
  setup(true);
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Исправить место", true));
  const building = await screen.findByLabelText("Дом");
  const premises = screen.getByLabelText("Помещение");
  expect(building.compareDocumentPosition(premises) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByLabelText("Причина исправления")).toBeInTheDocument();
});

it.each([
  { edit: false, opener: "Новое обращение", premisesLabel: "Моё помещение" },
  { edit: true, opener: "Исправить место", premisesLabel: "Помещение" },
])("$opener ограничивает помещения выбранным домом и сбрасывает прежнее помещение", async ({
  edit, opener, premisesLabel,
}) => {
  if (edit) testIdentity.roles = ["administrator"];
  const record = setup(edit);
  if (edit) Object.assign(record, { building_id: "b1", premises_id: "p1" });
  const buildings = [
    { id: "b3", name: "100/13 к.10" },
    { id: "b2", name: "100/13 к.2" },
    { id: "b1", name: "100/13 к.1" },
  ];
  const premises = [
    { id: "p1", building_id: "b1", kind: "apartment", number: "11" },
    { id: "p2", building_id: "b2", kind: "apartment", number: "22" },
  ];
  const fallback = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/context") return { buildings, premises: edit ? [] : premises };
    if (path === "/v1/registry/premises") return { items: premises };
    return fallback(path, options);
  });

  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  if (edit) fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton(opener));
  const house = await screen.findByRole("combobox", { name: "Дом" });
  const premise = screen.getByRole("combobox", { name: premisesLabel });
  const option = ".field-select-item-option-content";
  if (!edit) {
    fireEvent.mouseDown(premise);
    expect(await screen.findByText("100/13 корпус 1, квартира 11", { selector: option })).toBeVisible();
    fireEvent.mouseDown(house);
    expect((await screen.findAllByText(/^100\/13 корпус \d+$/, { selector: option })).map(node => node.textContent)).toEqual([
      "100/13 корпус 1", "100/13 корпус 2", "100/13 корпус 10",
    ]);
    fireEvent.click(screen.getByText("100/13 корпус 1", { selector: option }));
    fireEvent.mouseDown(premise);
    expect(await screen.findByText("Квартира 11", { selector: option })).toBeVisible();
    expect(screen.queryByText("Квартира 22", { selector: option })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Квартира 11", { selector: option }));
  }
  const selectedPremise = () => premise.closest(".field-select")?.querySelector(".field-select-selection-item");
  expect(selectedPremise()).toHaveTextContent("Квартира 11");

  fireEvent.mouseDown(house);
  fireEvent.click(await screen.findByText("100/13 корпус 2", { selector: option }));
  expect(selectedPremise()).toBeNull();
  fireEvent.mouseDown(premise);
  expect(await screen.findByText("Квартира 22", { selector: option })).toBeVisible();
  expect(screen.queryByText("Квартира 11", { selector: option })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Квартира 22", { selector: option }));

  fireEvent.mouseDown(house);
  fireEvent.click(await screen.findByText("100/13 корпус 10", { selector: option }));
  fireEvent.mouseDown(premise);
  expect(await screen.findByText("Нет доступных помещений в этом доме")).toBeVisible();
});

it.each([
  ["Итоговый ответ", "submit_result", "Итоговый ответ жителю", "summary"],
])("%s не требует отдельного пояснения", async (label, action, field, key) => {
  const row = setup(true);
  row.state = "reviewing";
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton(label, true));
  expect(screen.queryByLabelText("Причина / пояснение")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(field), { target: { value: "Содержательное описание" } });
  fireEvent.click(await findButton(label, true));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
    "/v1/requests/r/transitions", expect.objectContaining({ body: expect.objectContaining({
      action, payload: expect.objectContaining({ [key]: "Содержательное описание" }),
 }) }),
  ));
});

it("предупреждает о незакрытых заданиях над кнопкой и разрешает отправить итоговый ответ", async () => {
  const row = setup(true);
  Object.assign(row, { kind: "request", work_execution_required: true, tasks: [
    { id: "open", number: "ЗД-1", state: "in_progress", title: "Обращение З-26-00001", instruction: "Общая территория\n\nПроверить освещение" },
    { id: "legacy", number: "ЗД-4", state: "awaiting_acceptance" },
    { id: "accepted", number: "ЗД-2", state: "accepted_admin" },
    { id: "canceled", number: "ЗД-3", state: "canceled" },
  ] });
  const fetchDefault = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation((path, options) => path === "/v1/tasks/legacy"
    ? Promise.resolve({ title: "Осмотр", instruction: "Осмотреть подъезд" })
    : fetchDefault(path, options));
  row.state = "in_work";
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Итоговый ответ", true));
  fireEvent.change(screen.getByLabelText("Итоговый ответ жителю"), {
    target: { value: "Работы выполнены" },
 });
  const panel = within(screen.getByRole("region", { name: "Итоговый ответ" }));
  const warning = panel.getByRole("alert");
  expect(within(warning).getByText("Незакрытые связанные задания")).toBeVisible();
  expect(within(warning).getAllByRole("listitem")).toHaveLength(2);
  expect(within(warning).getByRole("link", { name: "ЗД-1 — Проверить освещение" })).toHaveAttribute("href", "/tasks?task=open");
  const legacyLink = await within(warning).findByRole("link", { name: "ЗД-4 — Осмотреть подъезд" });
  expect(legacyLink).toHaveAttribute("href", "/tasks?task=legacy");
  expect(legacyLink).toHaveAttribute("target", "_blank");
  expect(within(warning).queryByRole("link", { name: /ЗД-[23]/ })).not.toBeInTheDocument();
  const submit = panel.getByRole("button", { name: "Итоговый ответ" });
  expect(warning.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
    "/v1/requests/r/transitions", expect.objectContaining({ body: expect.objectContaining({
      action: "submit_result",
      payload: expect.objectContaining({
        confirmation_payload: expect.objectContaining({ summary: "Работы выполнены" }),
 }),
 }) }),
  ));
});

it("итоговый ответ сохраняет один принятый отчёт и показывает только его фотографии", async () => {
  const row = setup(true);
  row.state = "in_work";
  Object.assign(row, { tasks: [
    { id: "t1", number: "ЗД-1", state: "accepted_admin", reports: [
      { id: "old", version: 1, attachments: [{ id: "old-photo", filename: "Старая.png", mime: "image/png" }] },
      { id: "chosen", version: 2, attachments: [
        { id: "preview", filename: "Ремонт.png", mime: "image/png" },
        { id: "document", filename: "Акт.pdf", mime: "application/pdf" },
      ] },
    ] },
    { id: "t2", number: "ЗД-2", state: "accepted_admin", reports: [{ id: "second", version: 1, attachments: [] }] },
    { id: "t3", number: "ЗД-3", state: "on_review", reports: [{ id: "review", version: 1 }] },
  ] });
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation((path, options) => path === "/v1/files/preview/url"
    ? Promise.resolve({ url: "https://example.test/report.png" })
    : original(path, options));
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Итоговый ответ", true));
  const panel = within(screen.getByRole("region", { name: "Итоговый ответ" }));
  fireEvent.mouseDown(panel.getByLabelText("Отчёт по заданию"));
  expect(screen.queryByText("ЗД-1 · отчёт версии 1")).not.toBeInTheDocument();
  expect(screen.queryByText("ЗД-3 · отчёт версии 1")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByText("ЗД-1 · отчёт версии 2"));
  const gallery = within(panel.getByRole("list", { name: "Фотографии выбранного отчёта" }));
  expect(gallery.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.click(gallery.getByRole("button", { name: "Открыть фото Ремонт.png" }));
  const preview = within(await screen.findByRole("dialog", { name: "Ремонт.png" }));
  expect(preview.getByRole("img", { name: "Ремонт.png" })).toBeInTheDocument();
  fireEvent.click(preview.getByRole("button", { name: "Закрыть" }));
  fireEvent.change(panel.getByLabelText("Итоговый ответ жителю"), { target: { value: "Работы завершены" } });
  fireEvent.click(panel.getByRole("button", { name: "Итоговый ответ" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r/transitions", expect.objectContaining({
    body: expect.objectContaining({ payload: expect.objectContaining({
      confirmation_payload: { summary: "Работы завершены", document_version_ids: [], selected_task_report_id: "chosen" },
    }) }),
  })));
});

it.each([false, true])("отклонение требует только причину, работы начаты: %s", async started => {
  const row = setup(true);
  row.state = "reviewing";
  if (started) Object.assign(row, { work_started_at: "2026-10-17T00:00:00Z" });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Отклонить", true));
  expect(screen.queryByLabelText("Остановка работ и обязательства")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Дальнейший маршрут")).not.toBeInTheDocument();
  const reason = started ? "Работы остановлены, обязательства урегулированы" : "Не относится к ОСИ";
  fireEvent.change(screen.getByLabelText(started ? "Причина отклонения и урегулирование обязательств" : "Причина отклонения"), {
    target: { value: reason },
  });
  fireEvent.click(await findButton("Отклонить", true));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
    "/v1/requests/r/transitions", expect.objectContaining({ body: expect.objectContaining({
      action: "reject", reason, payload: expect.any(Object),
    }) }),
  ));
  const submission = vi.mocked(apiFetch).mock.calls.find(([path]) => path === "/v1/requests/r/transitions");
  expect(submission?.[1]?.body).not.toHaveProperty("payload.route");
  if (started) expect(submission?.[1]?.body).toHaveProperty("payload.stop_resolution", reason);
  else expect(submission?.[1]?.body).not.toHaveProperty("payload.stop_resolution");
});

it.each(["b1", null])("назначает исполнителя одной операцией с ключом повтора, дом: %s", async buildingId => {
  const row = setup(true);
  Object.assign(row, { state: "reviewing", building_id: buildingId, location_text: buildingId ? null : "Двор у детской площадки" });
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/r/task-assignees") return { items: [{ id: "worker", full_name: "Исполнитель дома" }] };
    return original(path, options);
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Назначить исполнителя", true));
  expect(screen.queryByLabelText("Причина / пояснение")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Описание работы")).toHaveValue("Выполнить задачу по обращению З-26-00001 «Вопрос жителя»");
  fireEvent.click(await findButton("Назначить исполнителя", true));
  expect(apiFetch).not.toHaveBeenCalledWith("/v1/requests/r/start-work", expect.anything());
  fireEvent.mouseDown(screen.getByLabelText("Исполнитель"));
  fireEvent.click(await screen.findByText("Исполнитель дома", { selector: ".field-select-item-option-content" }));
  fireEvent.change(screen.getByLabelText("Срок выполнения"), { target: { value: "2099-01-01T15:00" } });
  fireEvent.change(screen.getByLabelText("Описание работы"), { target: { value: "Проверить водоснабжение" } });
  fireEvent.click(await findButton("Назначить исполнителя", true));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r/start-work", expect.objectContaining({
    method: "POST", idempotencyKey: expect.any(String), body: {
      expected_version: 4, plan: "Проверить водоснабжение", assignee_person_id: "worker",
      due_at: new Date("2099-01-01T15:00").toISOString(),
 },
 })));
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/requests/r/transitions")).toHaveLength(0);
});

it("объясняет привязку дома и возвращает к назначению с прежним описанием", async () => {
  const row = setup(true);
  Object.assign(row, { state: "reviewing", building_id: null, location_text: "Дом 100/7" });
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/context") return { buildings: [{ id: "b1", name: "100/7" }], premises: [] };
    if (path === "/v1/requests/r" && options?.method === "PATCH") Object.assign(row, { building_id: "b1", version: 5 });
    return original(path, options);
  });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Назначить исполнителя", true));
  const editor = () => within(screen.getByRole("region", { name: "Назначить исполнителя" }));
  expect(editor().getByText("Место указано текстом")).toBeVisible();
  expect(editor().getByRole("button", { name: "Назначить исполнителя" })).toBeEnabled();
  fireEvent.change(editor().getByLabelText("Описание работы"), { target: { value: "Проверить освещение" } });
  fireEvent.click(editor().getByRole("button", { name: "Исправить место" }));

  const place = within(await screen.findByRole("region", { name: "Исправить место обращения" }));
  fireEvent.mouseDown(place.getByRole("combobox", { name: "Дом" }));
  fireEvent.click(await screen.findByText("100/7", { selector: ".field-select-item-option-content" }));
  fireEvent.change(place.getByLabelText("Причина исправления"), { target: { value: "Привязка по адресу" } });
  fireEvent.click(place.getByRole("button", { name: "Сохранить с историей" }));

  await waitFor(() => expect(editor().getByRole("button", { name: "Назначить исполнителя" })).toBeEnabled());
  expect(editor().getByLabelText("Описание работы")).toHaveValue("Проверить освещение");
  expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r", expect.objectContaining({
    method: "PATCH", body: expect.objectContaining({ building_id: "b1", expected_version: 4 }),
  }));
  expect(apiFetch).not.toHaveBeenCalledWith("/v1/requests/r/start-work", expect.anything());
});

it("держит просрочку над формой действия и возвращает переписку после её закрытия", async () => {
  const row = setup(true);
  testIdentity.roles = ["administrator"];
  Object.assign(row, {
    state: "reviewing",
    overdue_since: "2020-01-01T00:00:00Z",
    first_response_due_at: "2020-01-01T00:00:00Z",
    tasks: [],
  });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("region", { name: "Переписка" })).toBeInTheDocument();
  expect(dialog.queryByRole("region", { name: "Связанные задания" })).not.toBeInTheDocument();
  expect(dialog.queryByRole("region", { name: "Комплект документов" })).not.toBeInTheDocument();

  fireEvent.click(await findButton("Назначить исполнителя", true));
  const editor = dialog.getByRole("region", { name: "Назначить исполнителя" });
  const warning = dialog.getByRole("alert", { name: "Просрочка обращения" });
  expect(warning.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(dialog.queryByRole("region", { name: "Переписка" })).not.toBeInTheDocument();

  fireEvent.click(within(editor).getByRole("button", { name: "Отмена" }));
  expect(await dialog.findByRole("region", { name: "Переписка" })).toBeInTheDocument();
  expect(dialog.queryByRole("region", { name: "Комплект документов" })).not.toBeInTheDocument();
});

it("показывает комплект документов с назначенными обязательствами", async () => {
  setup(true);
  testIdentity.roles = ["administrator"];
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/documents/obligations?request_id=r") {
      return { items: [{ basis: "Акт выполненных работ", phase: "before_acceptance", prepared_name: "Исполнитель", due_at: "2099-01-01T10:00:00Z" }] };
    }
    return original(path, options);
  });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const documents = await screen.findByRole("region", { name: "Комплект документов" });
  expect(within(documents).getByText("Акт выполненных работ")).toBeInTheDocument();
});

it("итоговый ответ — главное действие обращения в работе с открытым заданием", async () => {
  const row = setup(true);
  row.state = "in_work";
  Object.assign(row, { tasks: [{ id: "task-id", number: "ЗД-42", assignee_name: "Исполнитель дома", state: "awaiting_acceptance", due_at: "2099-01-01T10:00:00Z" }] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  expect(await screen.findByRole("link", { name: "ЗД-42" })).toHaveAttribute("href", "/tasks?task=task-id");
  const timeline = within(screen.getByRole("region", { name: "Хронология обращения" }));
  expect(timeline.getByText("Исполнитель дома")).toBeInTheDocument();
  expect(timeline.getByText("Ожидает принятия")).toBeInTheDocument();
  const actions = within(screen.getByRole("region", { name: "Действия по процессу" }));
  expect(actions.getAllByRole("button")[0]).toHaveTextContent("Итоговый ответ");
  expect(actions.getByRole("button", { name: "Итоговый ответ" })).toHaveAttribute("data-variant", "default");
  expect(actions.queryByRole("link", { name: "Проверить связанные задания" })).not.toBeInTheDocument();
  expect(timeline.getByRole("heading", { name: "Задание сформировано" }).closest("li")).toHaveAttribute("id", "request-tasks");
  expect(screen.queryByRole("region", { name: "Связанные задания" })).not.toBeInTheDocument();
});

it("объединяет переходы обращения и отчёт задания, сохраняя видимость вложений", async () => {
  const row = setup(true);
  const created = "2026-10-17T03:00:00Z";
  const clarified = "2026-10-17T04:00:00Z";
  const reported = "2026-10-17T05:00:00Z";
  Object.assign(row, {
    created_at: created, confirmation: null,
    log: [{
      id: "clarify", from_state: "reviewing", to_state: "need_clarification", at: clarified,
      actor_person_id: "manager", actor_name: "Диспетчер", reason: "Скрытый вопрос",
      meta: { action: "ask_clarification" },
    }],
    messages: [{
      id: "hidden", channel: "resident", author_person_id: "manager", created_at: clarified,
      text: "Скрытый вопрос", restricted_at: reported,
    }],
    attachments: [{
      id: "hidden-file", filename: "Скрытая фотография.png", mime: "image/png",
      owner_id: "hidden", owner_type: "message", bucket: "resident", status: "complete",
    }],
    tasks: [{
      id: "related", number: "ЗД-42", created_at: created, state: "accepted_admin", log: [{
        id: "approve", from_state: "on_review", to_state: "accepted_admin", at: "2026-10-17T06:00:00Z",
        meta: { report_version: 1, document_versions: [] },
      }],
      reports: [{ version: 1, created_at: reported, result: "Насос исправлен", author_name: "Исполнитель",
        attachments: [{ id: "report-file", filename: "Фото насоса.png", mime: "image/png" }] }],
    }],
  });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const timeline = within(await screen.findByRole("region", { name: "Хронология обращения" }));
  expect(timeline.getAllByRole("heading", { level: 5 }).map(heading => heading.textContent)).toEqual([
    "Отчёт сформирован · версия 1", "Запрошено уточнение", "Задание сформировано", "Обращение сформировано",
  ]);
  expect(timeline.getByText(/Нужно уточнение$/)).toBeInTheDocument();
  expect(timeline.getByText(/ЗД-42 · Принято администратором$/)).toBeInTheDocument();
  expect(timeline.queryByRole("heading", { name: /Отчёт принят/ })).not.toBeInTheDocument();
  expect(timeline.getByText("Сообщение скрыто")).toBeInTheDocument();
  expect(timeline.queryByText("Скрытый вопрос")).not.toBeInTheDocument();
  expect(timeline.queryByText("Скрытая фотография.png")).not.toBeInTheDocument();
  expect(timeline.getByRole("button", { name: "Открыть фото Фото насоса.png" })).toBeInTheDocument();
});

it("выбор колонок обращений скрывает описание и сохраняется отдельно от заданий", async () => {
  setup();
  localStorage.setItem("columns.tasks", JSON.stringify(["assignee_name"]));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  await findButton("З-26-00001");
  fireEvent.click(screen.getByRole("button", { name: "Колонки" }));
  const settings = await screen.findByRole("group", { name: "Видимые колонки" });
  fireEvent.click(within(settings).getByRole("checkbox", { name: "Описание" }));
  expect(screen.queryByRole("columnheader", { name: "Описание" })).not.toBeInTheDocument();
  // Срок скрыт по умолчанию и попадает в сохранение как явно скрытая колонка.
  expect(JSON.parse(localStorage.getItem("columns.requests")!)).toEqual({ v: 2, hidden: ["first_response_due_at", "description"] });
  // Задания не настраивались — старое сохранение не переписывается без изменений.
  expect(JSON.parse(localStorage.getItem("columns.tasks")!)).toEqual(["assignee_name"]);
});

it("поиск, состояние и период применяются автоматически без кнопки Применить", async () => {
  setup();
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  await findButton("З-26-00001");
  expect(screen.queryByRole("button", { name: "Применить" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Поиск обращений"), { target: { value: "кран" } });
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/search",
    expect.objectContaining({ body: expect.objectContaining({ search: "кран", cursor: undefined }) })));
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Статус обращения" }));
  fireEvent.click(await screen.findByText("В работе", { selector: ".field-select-item-option-content" }));
  fireEvent.change(screen.getByLabelText("Период с"), { target: { value: "2026-10-20" } });
  fireEvent.change(screen.getByLabelText("Период по"), { target: { value: "2026-10-22" } });
  await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/v1/requests/search",
    expect.objectContaining({ body: expect.objectContaining({ search: "кран", state: "in_work",
      from: "2026-10-20T00:00:00+05:00", to: "2026-10-22T23:59:59.999+05:00" }) })));
});

it("запоздавший ответ предыдущего фильтра не заменяет новые обращения", async () => {
  setup();
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  let resolveOld!: (value: unknown) => void;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/search" && (options?.body as { state?: string } | undefined)?.state === "in_work") {
      return new Promise(resolve => { resolveOld = resolve; });
 }
    return original(path, options);
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  await findButton("З-26-00001");
  const stateFilter = screen.getByRole("combobox", { name: "Статус обращения" });
  fireEvent.mouseDown(stateFilter);
  fireEvent.click(await screen.findByText("В работе", { selector: ".field-select-item-option-content" }));
  await waitFor(() => expect(resolveOld).toBeDefined());
  fireEvent.mouseDown(stateFilter.closest(".field-select")!.querySelector(".field-select-clear")!);
  await findButton("З-26-00001");
  await act(async () => { resolveOld({ items: [] }); });
  await waitFor(() => expect(screen.getByText("З-26-00001", { selector: "button > span" })).toBeInTheDocument());
});

it("показывает инициатора, сортирует по имени и отправляет поиск на сервер", async () => {
  setup();
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => path === "/v1/requests/search"
    ? { items: [
      { id: "r-z", number: "З-26-00002", description: "Второе", kind: "question", state: "new", author_name: "Яков Петров" },
      { id: "r-a", number: "З-26-00001", description: "Первое", kind: "question", state: "new", author_name: "Анна Соколова" },
      { id: "r-n", number: "З-26-00003", description: "Третье", kind: "question", state: "new", author_name: null },
    ] } : original(path, options));
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  await screen.findByText("Яков Петров");
  const header = screen.getByRole("columnheader", { name: /Инициатор/ });
  const names = () => screen.getAllByRole("row").slice(1).map(row => row.textContent);
  fireEvent.click(header);
  expect(names()[0]).toContain("Анна Соколова");
  expect(names()[2]).toContain("Не указан");
  fireEvent.click(header);
  expect(names()[0]).toContain("Яков Петров");
  expect(names()[2]).toContain("Не указан");
  fireEvent.change(screen.getByLabelText("Поиск обращений"), { target: { value: "Соколова" } });
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/search",
    expect.objectContaining({ body: expect.objectContaining({ search: "Соколова", cursor: undefined }) })));
});

it("принятие на рассмотрение выполняется одним нажатием без панели подтверждения", async () => {
  const row = setup(true);
  row.state = "new";
  row.author_person_id = "resident";
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  let finish!: () => void;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/r/transitions") {
      await new Promise<void>(resolve => { finish = resolve; });
      row.state = "reviewing";
      row.version++;
      return row;
 }
    return original(path, options);
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const button = await findButton("Принять на рассмотрение");
  fireEvent.click(button);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r/transitions", expect.objectContaining({
    method: "POST", body: expect.objectContaining({ action: "start_review", expected_version: 4 }),
 })));
  expect(screen.queryByRole("region", { name: "Принять на рассмотрение" })).not.toBeInTheDocument();
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path.endsWith("/transitions"))).toHaveLength(1);
  await act(async () => { finish(); });
  await waitFor(() => expect(button).not.toBeInTheDocument());
  expect(screen.getAllByText("На рассмотрении").length).toBeGreaterThan(0);
});

it("ошибка прямого принятия остаётся в карточке и позволяет повторить действие", async () => {
  const row = setup(true);
  row.state = "new";
  row.author_person_id = "resident";
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests/r/transitions") throw new Error("Не удалось принять обращение");
    return original(path, options);
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  fireEvent.click(await findButton("Принять на рассмотрение"));
  expect(await screen.findByText("Не удалось принять обращение")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Принять на рассмотрение" })).not.toBeInTheDocument();
  expect(await findButton("Принять на рассмотрение")).toBeEnabled();
});

it.each(["request", "question"])("на рассмотрении %s: пять действий видны сразу в согласованном порядке", async kind => {
  const row = setup(true);
  row.state = "reviewing";
  row.kind = kind;
  row.author_person_id = "resident";
  Object.assign(row, { first_response_due_at: "2099-01-01T10:00:00Z" });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  await findButton("Назначить исполнителя");
  const overview = within(screen.getByRole("region", { name: "Сейчас по процессу" }));
  expect(overview.queryByText(/Кто действует дальше/)).not.toBeInTheDocument();
  expect(overview.getByText(/Первый ответ до/)).toBeInTheDocument();
  const actions = within(screen.getByRole("region", { name: "Действия по процессу" }));
  const buttons = actions.getAllByRole("button");
  expect(buttons.map(button => button.textContent)).toEqual([
    "Назначить исполнителя", "Итоговый ответ", "Запросить уточнение", "Отложить", "Отклонить",
  ]);
  expect(buttons[0]).toHaveAttribute("data-variant", "default");
  expect(buttons.slice(1).every(button => button.dataset.variant !== "default")).toBe(true);
  expect(actions.queryByRole("button", { name: "Другие действия" })).not.toBeInTheDocument();
});

it("переход из графика переносит показатель и точный полуоткрытый интервал в API", async () => {
  setup();
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => path === "/v1/dashboard/requests" ? { items: [] } : original(path, options));
  const query = new URLSearchParams({ dashboard: "1", period: "year", measure: "closed", from: "2026-10-01T00:00:00+05:00", until: "2026-11-01T00:00:00+05:00", kind: "question" });
  render(<MemoryRouter initialEntries={[`/requests?${query}`]}><RequestsPage /></MemoryRouter>);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/dashboard/requests", expect.objectContaining({ body: expect.objectContaining({ measure: "closed", kind: "question", from: "2026-10-01T00:00:00+05:00", to: "2026-11-01T00:00:00+05:00" }) })));
  expect(screen.getByText("Закрыто · год")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Сбросить фильтр графика" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/search", expect.anything()));
});

it.each([true, false])("проверка отчёта из обращения учитывает право приёмки (%s)", async canApprove => {
  const request = setup(true);
  const reports = [
    { id: "old", version: 1, result: "Первый результат" },
    { id: "latest", version: 2, result: "Актуальный результат", missing_evidence: ["Фото"] },
  ];
  Object.assign(request, { state: "in_work", tasks: [
    { id: "task", number: "ЗД-42", state: "on_review", reports },
  ] });
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/tasks/task") return { state: "on_review", version: 8, can_manage: true, can_approve: canApprove, reports };
    if (path === "/v1/tasks/task/transitions") {
      Object.assign(request, { tasks: [{ id: "task", number: "ЗД-42", state: "accepted_admin", reports }] });
      return { id: "task" };
    }
    return original(path, options);
  });
  render(<MemoryRouter><RequestsPage /></MemoryRouter>);
  fireEvent.click(await findButton("З-26-00001"));
  const previous = await screen.findByRole("heading", { name: "Отчёт сформирован · версия 1" });
  const latest = screen.getByRole("heading", { name: "Отчёт сформирован · версия 2" });
  const latestCard = within(latest.closest("li")!);
  expect(await latestCard.findByRole("button", { name: "Вернуть на доработку" })).toBeVisible();
  expect(latestCard.getByRole("button", { name: "Отменить" })).toBeVisible();
  expect(within(previous.closest("li")!).queryByRole("button", { name: "Вернуть на доработку" })).not.toBeInTheDocument();
  if (!canApprove) {
    expect(latestCard.queryByRole("button", { name: "Принять результат" })).not.toBeInTheDocument();
    return;
  }
  fireEvent.click(latestCard.getByRole("button", { name: "Принять результат" }));
  const panel = within(await screen.findByRole("region", { name: "Принять результат" }));
  fireEvent.click(panel.getByRole("checkbox", { name: "Результат и чек-лист проверены" }));
  fireEvent.change(panel.getByLabelText("Решение по отсутствующему доказательству: Фото"), {
    target: { value: "Проверено на месте" },
  });
  fireEvent.click(panel.getByRole("button", { name: "Принять результат" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/task/transitions", expect.objectContaining({
    method: "POST", idempotencyKey: expect.any(String), body: {
      action: "approve", version: 8, report_version: 2, result_checked: true,
      evidence_decisions: [{ requirement_id: "Фото", reason: "Проверено на месте" }],
    },
  })));
  await waitFor(() => expect(latestCard.queryByRole("button", { name: "Принять результат" })).not.toBeInTheDocument());
});
