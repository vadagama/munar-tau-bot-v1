import { PAGE_REFRESH_EVENT } from "@munar/client/use-page-refresh";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StaffPage } from "./staff";
import { apiFetch } from "@munar/client/api";
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
vi.mock(
  "../lib/identity",
  () => ({
    useCabinetIdentity: () => ({
      roles: ["chairman"],
      identity: { me: { person: { id: "chair" } } },
 }),
 }),
);
afterEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
// getByRole вычисляет CSS видимости для всего большого дерева AntD в jsdom.
// Для действий проверяем текст реальной кнопки, для полей — связь с label.
const buttonText = (name: string) => (_: string, element: Element | null) =>
  element?.textContent === name;
function button(name: string, root: HTMLElement = document.body) {
  const control = within(root).getByText(buttonText(name), { selector: "button" });
  expect(control).toBeVisible();
  expect(control).toBeEnabled();
  return control;
}
async function findButton(name: string) {
  const control = await screen.findByText(buttonText(name), { selector: "button" });
  expect(control).toBeVisible();
  expect(control).toBeEnabled();
  return control;
}
function actionRegion(name: string) {
  return screen.getByLabelText(name, { selector: '[role="region"]' });
}
const detail = {
  id: "worker",
  full_name: "Иван Тестов",
  phone_e164: "+70000000000",
  telegram_username: "oleg_san_krasnov",
  roles: ["executor"],
  effective_roles: ["executor"],
  version: "v1",
  can_edit: true,
  workload: { tasks: 2, requests: 1, schedules: 0 },
  history: [],
  assignments: [],
};
function setup(chairmanAccess?: { occupied: boolean }) {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/staff") {
      return {
        items: [{ ...detail, open_tasks: 2 }],
        chairman_occupied: chairmanAccess?.occupied,
        available_roles: chairmanAccess ? ["chairman"] : [
          "administrator",
          "deputy",
          "executor",
          "duty",
          "finance",
          "doc_reviewer",
        ],
        can_edit: true,
 };
 }
    if (path === "/v1/staff/worker/roles" && options?.method === "POST") {
      return { id: "worker", roles: [], version: "v2" };
 }
    if (path === "/v1/staff/worker") return detail;
    if (path.startsWith("/v1/staff/candidates")) return { items: [] };
    throw Error(path);
 });
}
it("Telegram-имя сотрудника — колонка ссылкой, поиск по нему, имя в карточке", async () => {
  setup();
  render(<StaffPage />);
  const link = await screen.findByRole("link", { name: "@oleg_san_krasnov" });
  expect(link).toHaveAttribute("href", "https://t.me/oleg_san_krasnov");
  const search = screen.getByRole("searchbox", { name: "Поиск сотрудников" });
  fireEvent.change(search, { target: { value: "oleg_san" } });
  expect(screen.getByText("Иван Тестов")).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "нет такого" } });
  expect(screen.getByText("Сотрудников не найдено")).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(await findButton("Иван Тестов"));
  const drawer = await screen.findByRole("dialog");
  const cardLink = await within(drawer).findByRole("link", { name: "@oleg_san_krasnov" });
  expect(cardLink).toHaveAttribute("href", "https://t.me/oleg_san_krasnov");
});

it("редактирует перечень ролей в единственной шторке без домов и сроков", async () => {
  setup();
  render(<StaffPage />);
  fireEvent.click(await findButton("Иван Тестов"));
  fireEvent.click(await findButton("Изменить роли"));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.click(screen.getByLabelText("Дежурный"));
  fireEvent.change(screen.getByLabelText("Причина изменения"), {
    target: { value: "Дежурство" },
 });
  fireEvent.click(
    button("Сохранить роли", actionRegion("Изменение ролей")),
  );
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      "/v1/staff/worker/roles",
      expect.objectContaining({
        method: "POST",
        idempotencyKey: expect.any(String),
        body: {
          roles: ["executor", "duty"],
          expected_version: "v1",
          reason: "Дежурство",
 },
 }),
    )
  );
  expect(screen.queryByLabelText("Дома")).toBeNull();
  expect(screen.queryByLabelText("Срок полномочий")).toBeNull();
});
it("прекращение полномочий показывает обязанности и отправляет пустой перечень с причиной", async () => {
  setup();
  render(<StaffPage />);
  fireEvent.click(await findButton("Иван Тестов"));
  fireEvent.click(
    await findButton("Прекратить полномочия"),
  );
  expect(
    (await screen.findAllByText(/Задания: 2/)).some((el) =>
      el.textContent?.includes("расписания")
    ),
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("Причина изменения"), {
    target: { value: "Завершение работы" },
 });
  fireEvent.click(
    button("Прекратить полномочия", actionRegion("Прекращение полномочий")),
  );
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      "/v1/staff/worker/roles",
      expect.objectContaining({
        body: {
          roles: [],
          expected_version: "v1",
          reason: "Завершение работы",
 },
 }),
    )
  );
});

it("добавляет зарегистрированного пользователя с выбранной ролью", async () => {
  setup();
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, opts) => {
    if (path.startsWith("/v1/staff/candidates")) {
      return {
        items: [{
          id: "new",
          full_name: "Новый Тестов",
          phone_e164: "+70000000001",
 }],
 };
 }
    if (path === "/v1/staff/new") {
      return {
        ...detail,
        id: "new",
        full_name: "Новый Тестов",
        roles: [],
        version: "empty",
 };
 }
    if (path === "/v1/staff/new/roles") {
      return { id: "new", roles: ["duty"], version: "added" };
 }
    return original(path, opts);
 });
  render(<StaffPage />);
  fireEvent.click(
    await findButton("Добавить сотрудника"),
  );
  expect(apiFetch).toHaveBeenCalledWith("/v1/staff/candidates/search", {
    method: "POST",
    body: { query: "" },
 });
  fireEvent.mouseDown(
    screen.getByLabelText("Зарегистрированный пользователь", { selector: "input" }),
  );
  fireEvent.click(await screen.findByText("Новый Тестов · +70000000001"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/staff/new"));
  fireEvent.click(screen.getByLabelText("Дежурный"));
  fireEvent.change(screen.getByLabelText("Причина изменения"), {
    target: { value: "Приём на работу" },
 });
  fireEvent.click(
    button("Добавить сотрудника", actionRegion("Добавить сотрудника")),
  );
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      "/v1/staff/new/roles",
      expect.objectContaining({
        method: "POST",
        body: {
          roles: ["duty"],
          reason: "Приём на работу",
          expected_version: "empty",
 },
 }),
    )
  );
});
it("409 сохраняет выбранные роли и причину, обновляет версию без автоматической повторной записи", async () => {
  setup();
  let reads = 0, writes = 0;
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, opts) => {
    if (path === "/v1/staff/worker") {
      return { ...detail, version: ++reads === 1 ? "v1" : "v2" };
 }
    if (path === "/v1/staff/worker/roles") {
      writes++;
      throw Object.assign(Error("Конфликт"), { status: 409 });
 }
    return original(path, opts);
 });
  render(<StaffPage />);
  fireEvent.click(await findButton("Иван Тестов"));
  fireEvent.click(await findButton("Изменить роли"));
  fireEvent.click(screen.getByLabelText("Дежурный"));
  fireEvent.change(screen.getByLabelText("Причина изменения"), {
    target: { value: "Новая обязанность" },
 });
  fireEvent.click(
    button("Сохранить роли", actionRegion("Изменение ролей")),
  );
  await screen.findByText(/Данные обновлены, ваш ввод сохранён/);
  expect(screen.getByLabelText("Причина изменения")).toHaveValue(
    "Новая обязанность",
  );
  expect(screen.getByLabelText("Дежурный")).toBeChecked();
  expect(writes).toBe(1);
});

it("ошибка фонового чтения сохраняет открытое редактирование и введённую причину", async () => {
  setup();
  let fail = false;
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path, opts) => {
    if (path === "/v1/staff" && fail) throw Error("Временная ошибка сети");
    return original(path, opts);
 });
  render(<StaffPage />);
  fireEvent.click(await findButton("Иван Тестов"));
  fireEvent.click(await findButton("Изменить роли"));
  fireEvent.change(screen.getByLabelText("Причина изменения"), {
    target: { value: "Сохранить мой ввод" },
 });
  fail = true;
  await act(async () => {
    window.dispatchEvent(new Event(PAGE_REFRESH_EVENT));
 });
  expect(screen.getByLabelText("Причина изменения")).toHaveValue(
    "Сохранить мой ввод",
  );
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
});

it.each([false, true])("назначение председателя в кабинете техадмина, место занято: %s", async (occupied) => {
  setup({ occupied });
  render(<StaffPage />);
  fireEvent.click(await findButton("Иван Тестов"));
  fireEvent.click(await findButton("Изменить роли"));
  const chair = screen.getByLabelText("Председатель");
  expect(screen.getByLabelText("Исполнитель")).toBeDisabled();
  expect(screen.getByLabelText("Исполнитель")).toBeChecked();
  if (occupied) {
    expect(chair).toBeDisabled();
    expect(screen.getByText(/уже есть назначение председателя/)).toBeVisible();
    return;
  }
  fireEvent.click(chair);
  fireEvent.change(screen.getByLabelText(/Основание назначения/), { target: { value: "Протокол № 12 от 10.12.2026" } });
  fireEvent.click(button("Сохранить роли", actionRegion("Изменение ролей")));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/staff/worker/roles", expect.objectContaining({
    body: { roles: ["executor", "chairman"], expected_version: "v1", reason: "Протокол № 12 от 10.12.2026" },
  })));
});
