import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { apiFetch } from "@munar/client/api";
import * as features from "../lib/cabinet-features";
import { AppLayout } from "./app-layout";

const state = vi.hoisted(() => ({
  roles: ["chairman", "tech_admin"],
  withProfile: true,
  profileFailed: false,
  retry: vi.fn().mockResolvedValue(undefined),
  logout: vi.fn(),
}));
vi.mock("@refinedev/core", () => ({ useLogout: () => ({ mutate: state.logout }) }));
vi.mock("../lib/identity", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/identity")>(),
  useCabinetIdentity: () => ({
    roles: state.withProfile ? state.roles : [],
    isError: state.profileFailed,
    refreshIdentity: state.retry,
    identity: state.withProfile ? {
      fullName: "Тестовый житель",
      me: { profile: { id: "resident" }, person: { full_name: "Тестовый житель" } },
    } : undefined,
  }),
}));
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn().mockResolvedValue({ items: [] }) }));
afterEach(() => {
  cleanup();
  state.roles = ["chairman", "tech_admin"];
  state.withProfile = true;
  state.profileFailed = false;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// Стаб узкого экрана для сценариев телефона: совпадает со стабом setup.ts,
// но с управляемым matches (в jsdom matchMedia по умолчанию всегда десктоп).
function stubNarrowScreen(matches: boolean) {
  const original = window.matchMedia;
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  return () => Object.defineProperty(window, "matchMedia", { writable: true, value: original });
}
function cabinet(path = "/") {
  return (<MemoryRouter initialEntries={[path]}>
    <Routes><Route element={<AppLayout />}>
      <Route path="*" element={<div>Страница</div>} />
    </Route></Routes>
  </MemoryRouter>);
}
function show(path = "/") {
  return render(cabinet(path));
}
it("показывает меню и выбранную страницу только после загрузки профиля", () => {
  state.roles = ["administrator"];
  state.withProfile = false;
  const view = show("/tasks");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByText("Страница")).toBeNull();
  expect(screen.getByRole("status", { name: "Загрузка профиля" })).toBeVisible();

  state.withProfile = true;
  view.rerender(cabinet("/tasks"));
  expect(screen.getByRole("menuitem", { name: "Обращения" })).toBeVisible();
  expect(screen.getByRole("menuitem", { name: "Задания" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("Страница")).toBeVisible();
});
it("предлагает повторить загрузку при ошибке профиля", () => {
  state.withProfile = false;
  state.profileFailed = true;
  show();
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
  expect(state.retry).toHaveBeenCalledOnce();
});
it("порядок главного меню и вложенные настройки соответствуют структуре кабинета", () => {
  vi.spyOn(features, "worksMenuVisible", "get").mockReturnValue(false);
  vi.spyOn(features, "incidentsMenuVisible", "get").mockReturnValue(false);
  state.roles = ["chairman", "tech_admin"];
  show();
  const menu = screen.getByRole("menu");
  expect(Array.from(menu.children).map(item => item.textContent)).toEqual([
    "Главная", "Заявки", "Обращения", "Задания", "Публикации", "Документы", "Опросы", "Отчётность", "Пользователи",
    "Объекты эксплуатации", "Уведомления", "Журнал действий", "Настройки", "Руководство",
  ]);
  fireEvent.click(screen.getByText("Настройки", { exact: true }));
  expect(within(screen.getAllByRole("menu")[1]!).getAllByRole("menuitem").map(item => item.textContent)).toEqual([
    "Внешний вид", "Импорт и экспорт", "Настройки обращений", "Настройки заявок", "AI-ассистент", "Регламенты", "Шаблоны сообщений",
  ]);
});
it("настройки AI-ассистента скрыты вне разрешённых ролей (ADR-021)", () => {
  state.roles = ["chairman", "tech_admin"];
  show();
  fireEvent.click(screen.getByText("Настройки", { exact: true }));
  expect(screen.getByRole("menuitem", { name: "AI-ассистент" })).toBeVisible();
  cleanup();
  state.roles = ["administrator"];
  show();
  fireEvent.click(screen.getByText("Настройки", { exact: true }));
  expect(screen.queryByRole("menuitem", { name: "AI-ассистент" })).toBeNull();
});
it("прямая ссылка раскрывает пользователей и выделяет сотрудников", () => {
  state.roles = ["chairman"];
  show("/users/staff");
  expect(screen.getByRole("menuitem", { name: "Жители" })).toBeVisible();
  expect(screen.getByRole("menuitem", { name: "Сотрудники" })).toHaveAttribute("aria-current", "page");
});
it("технический администратор без деловой роли может открыть сотрудников", () => {
  state.roles = ["tech_admin"];
  show("/users/staff");
  expect(screen.getByRole("menuitem", { name: "Сотрудники" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("menuitem", { name: "Жители" })).toBeNull();
});
it("житель видит личные уведомления без служебных разделов", () => {
  state.roles = [];
  show("/notifications/preferences");
  expect(screen.queryByText("Пользователи")).toBeNull();
  expect(screen.queryByText("Настройки", { exact: true })).toBeNull();
  expect(screen.queryByText("Ошибки доставки")).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Мои настройки" })).toBeVisible();
});

it("импорт и экспорт раскрывает настройки и выделяет собственный пункт", () => {
  state.roles = ["administrator"];
  show("/registry-import");
  expect(screen.getByRole("menuitem", { name: "Импорт и экспорт" })).toBeVisible();
  expect(screen.getByRole("menuitem", { name: "Импорт и экспорт" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("menuitem", { name: "Помещения" })).toBeNull();
});

it("вне эмуляции не показывает выбор роли и не загружает персон", () => {
  show();
  expect(screen.queryByRole("combobox", { name: "Роль эмуляции" })).toBeNull();
  const allowed = ["/v1/requests/search", "/v1/tasks", "/v1/incidents", "/v1/meta/cabinet-appearance"];
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => !allowed.includes(path))).toEqual([]);
});
it.each([false, true])("профиль показывает инициалы и меню выхода на узком экране: %s", narrow => {
  const restore = stubNarrowScreen(narrow);
  try {
    state.withProfile = true;
    state.roles = [];
    show();
    const profile = screen.getByRole("button", { name: "Профиль" });
    expect(profile).toHaveTextContent("ТЖ");
    expect(screen.queryByRole("menuitem", { name: "Выйти" })).toBeNull();
    fireEvent.keyDown(profile, { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Тестовый житель" })).toBeVisible();
    fireEvent.click(screen.getByRole("menuitem", { name: "Выйти" }));
    expect(state.logout).toHaveBeenCalledOnce();
  } finally {
    restore();
  }
});

it("возвращает Аварии в меню при включении флага", () => {
  vi.spyOn(features, "incidentsMenuVisible", "get").mockReturnValue(true);
  state.roles = ["administrator"];
  show("/incidents");
  expect(screen.getByRole("menuitem", { name: "Аварии" })).toHaveAttribute("aria-current", "page");
});

it.each([
  ["/common-works", "Общие работы"], ["/job-templates", "Шаблоны работ"],
])("%s раскрывает группу Работы и выделяет свой пункт", (path, label) => {
  state.roles = ["chairman"];
  vi.spyOn(features, "worksMenuVisible", "get").mockReturnValue(true);
  show(path);
  expect(screen.getByRole("menuitem", { name: label })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("menuitem", { name: "Работы" })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("menuitem", { name: "Общие работы" })).toBeVisible();
  expect(screen.getByRole("menuitem", { name: "Шаблоны работ" })).toBeVisible();
});
it.each(["/tasks", "/tasks/mine"])("исполнитель на %s видит единый пункт Задания сразу после Обращений", path => {
  state.roles = ["executor"];
  show(path);
  const tasks = screen.getByRole("menuitem", { name: "Задания" });
  const requests = screen.getByRole("menuitem", { name: "Обращения" });
  expect(tasks).toHaveAttribute("aria-current", "page");
  expect(requests.closest("li")?.nextElementSibling).toBe(tasks.closest("li"));
  expect(screen.queryByRole("menuitem", { name: "Мои задания" })).not.toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Работы" })).not.toBeInTheDocument();
});

it.each([
 ["/registry/map", "Карта"], ["/registry/buildings", "Здания"], ["/registry/premises", "Помещения"],
 ["/registry/connections", "Привязки помещений"], ["/registry/phases", "Очереди"],
])("%s раскрывает Объекты эксплуатации и выделяет подраздел", (path, label) => {
 state.roles = ["administrator"];
 show(path);
 expect(screen.getByText("Объекты эксплуатации")).toBeVisible();
 expect(screen.getByRole("menuitem", {name: label})).toHaveAttribute("aria-current", "page");
 for (const name of ["Здания", "Помещения", "Привязки помещений", "Очереди"]) {
   expect(screen.getByRole("menuitem", {name})).toBeVisible();
 }
});

it("на десктопе меню видно без гамбургера", () => {
 show();
 expect(screen.getByRole("menu")).toBeVisible();
 expect(screen.queryByRole("button", { name: "Открыть меню" })).toBeNull();
});

it("на телефоне в шапке гамбургер и короткий заголовок, меню открывается и закрывается", () => {
 const restore = stubNarrowScreen(true);
 try {
   show();
   expect(screen.queryByRole("menu")).toBeNull();
   expect(screen.getByRole("button", { name: "Открыть меню" })).toBeVisible();
   expect(screen.getByText("Кабинет ОСИ")).toBeVisible();

   fireEvent.click(screen.getByRole("button", { name: "Открыть меню" }));
   expect(screen.getByRole("menu")).toBeVisible();

   fireEvent.click(screen.getByRole("menuitem", { name: "Обращения" }));
   expect(screen.queryByRole("menu")).toBeNull();
 } finally {
   restore();
 }
});
