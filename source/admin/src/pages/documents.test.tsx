import { mockTableScroll } from "../test/table-scroll";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DocumentsPage } from "./documents";
import { apiFetch } from "@munar/client/api";
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
vi.mock("../lib/identity", () => ({ useCabinetIdentity: () => ({ roles: ["administrator"], identity: { id: "p" } }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("показывает сбой и позволяет повторить чтение без записи", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/documents") throw new Error("Список недоступен");
    return { items: [] };
 });
  render(<DocumentsPage />);
  expect(await screen.findByText("Список недоступен")).toBeInTheDocument();
  fireEvent(window, new Event("cabinet:refresh-page"));
  expect(vi.mocked(apiFetch).mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});
it("показывает отсутствие документов", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [], total: 0 });
  render(<DocumentsPage />);
  expect(await screen.findByText("Документов нет")).toBeInTheDocument();
});
it("читатель видит версии без служебных действий", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/documents/obligations" ? { items: [] } : path === "/v1/documents" ? { items: [{ id: "d", title: "Инструкция", kind: "instruction", version: 3 }] } : {
    id: "d", title: "Инструкция", document_date: "2026-10-23", audience: "resident", version: 3,
    can_prepare: false, can_review: false, can_manage: false,
    versions: [{ id: "v", version: 1, state: "approved", attachment_id: "f", author_name: "Анна Ким", created_at: "2026-10-22T21:30:00Z" }], history: [{ reason: "Создание документа" }],
 });
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Инструкция" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("Проверен")).toBeInTheDocument();
  expect(within(dialog).getByText("Автор: Анна Ким")).toBeVisible();
  expect(within(dialog).getByText(/23\.10\.2026, 02:30/)).toBeVisible();
  expect(within(dialog).queryByText("История проверки")).toBeNull();
  expect(within(dialog).queryByRole("button", { name: "Вернуть" })).not.toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: "Новая версия" })).not.toBeInTheDocument();
});
it("конфликт версии сохраняет причину возврата в одной шторке", async () => {
  let version = 3;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "POST") { version = 4; throw Object.assign(new Error("Конфликт"), { status: 409 }); }
    if (path === "/v1/documents/obligations") return { items: [] };
    if (path === "/v1/documents") return { items: [{ id: "d", title: "Акт", kind: "act", version }] };
    return { id: "d", title: "Акт", audience: "staff", version, can_prepare: false, can_review: true, can_manage: true,
      versions: [{ id: "v", version: 1, state: "on_review", attachment_id: "file" }], history: [] };
 });
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Акт" }));
  fireEvent.click(await screen.findByRole("button", { name: "Вернуть" }));
  fireEvent.change(screen.getByLabelText("Причина / основание"), { target: { value: "Не указан объём работ" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  expect(await screen.findByText(/Карточка изменена другим пользователем/)).toBeInTheDocument();
  expect(screen.getByLabelText("Причина / основание")).toHaveValue("Не указан объём работ");
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
}, 15000);

it("подгружает документы после сбоя с того же смещения и сохраняет первую строку", async () => {
  const scroll = mockTableScroll();
  let attempts = 0;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/documents") return { items: [{ id: "a", title: "Первый акт" }], total: 4 };
    if (path === "/v1/documents?offset=1") {
      if (++attempts === 1) throw new Error("Нет связи");
      return { items: [{ id: "a", title: "Первый акт" }, { id: "b", title: "Второй акт" }], total: 4 };
    }
    if (path === "/v1/documents?offset=3") return { items: [{ id: "c", title: "Третий акт" }], total: 4 };
    return { items: [] };
  });
  render(<DocumentsPage />);
  await screen.findByText("Первый акт");
  scroll();
  fireEvent.click(await screen.findByRole("button", { name: "Повторить загрузку строк" }));
  expect(await screen.findByText("Второй акт")).toBeVisible();
  expect(screen.getByText("Первый акт")).toBeVisible();
  scroll();
  expect(await screen.findByText("Третий акт")).toBeVisible();
  expect(screen.getAllByText("Первый акт")).toHaveLength(1);
  scroll();
  expect(attempts).toBe(2);
});

it("открывает короткую форму с автоматическим номером и текущей датой Алматы", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [], total: 0 });
  render(<DocumentsPage />);
  await screen.findByText("Документов нет");
  fireEvent.click(screen.getByRole("button", { name: "Новый документ" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getAllByRole("textbox")[0]).toBe(dialog.getByRole("textbox", { name: "Номер документа" }));
  expect(dialog.getByRole("textbox", { name: "Номер документа" })).toHaveAttribute("readonly");
  const date = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty" }).format(new Date());
  expect(await dialog.findByDisplayValue(date)).toBeInTheDocument();
  for (const label of ["Стороны", "Подготовитель", "Проверяющий", "Обращение", "Задание (вместо обращения)", "Причина / основание"]) {
    expect(dialog.queryByLabelText(label)).not.toBeInTheDocument();
  }
});

it("удаляет документ только после подтверждения и обновляет реестр", async () => {
  let items = [{ id: "d", title: "Инструкция", version: 3, can_delete: true }];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/documents/d/delete") {
      expect(options?.body).toEqual({ expected_version: 3 });
      items = [];
      return { id: "d" };
    }
    return { items, total: items.length };
  });
  render(<DocumentsPage />);
  const trigger = await screen.findByRole("button", { name: "Удалить документ «Инструкция»" });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("button", { name: "Отмена" }));
  expect(items).toHaveLength(1);
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  expect(await screen.findByText("Документов нет")).toBeVisible();
});

it("выбирает дома по очереди, убирает файл и повторяет сохранение версии без второй карточки", async () => {
  vi.stubGlobal("URL", class extends URL {
    static override createObjectURL() { return "blob:document-preview"; }
    static override revokeObjectURL() {}
  });
  let creations = 0, versions = 0;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/registry/phases") return { items: [{ id: 3, name: "3-я очередь" }] };
    if (path === "/v1/registry/building-options") return { items: [
      { id: "b", code: "Дом 1", construction_phase: 3 }, { id: "c", code: "Дом 2" },
    ] };
    if (path === "/v1/documents" && options?.method === "POST") {
      creations++;
      expect(options.body).toMatchObject({ building_ids: ["b"], title: "Протокол" });
      return { id: "doc", version: 1 };
    }
    if (path === "/v1/files/upload-url") return { attachment_id: "file" };
    if (path === "/v1/documents/doc/versions") {
      expect(options?.body).toMatchObject({ attachment_id: "file", expected_version: 1 });
      if (++versions === 1) throw new Error("Временный сбой");
      return { id: "v" };
    }
    if (path === "/v1/documents/doc") return { id: "doc", title: "Протокол", history: [], versions: [{ id: "v", version: 1, attachment_id: "file" }] };
    return { items: [], total: 0 };
  });
  render(<DocumentsPage />);
  await screen.findByText("Документов нет");
  fireEvent.click(screen.getByRole("button", { name: "Новый документ" }));
  const editor = within(await screen.findByRole("region", { name: "Новый документ" }));
  fireEvent.click(await editor.findByRole("button", { name: "3-я очередь" }));
  fireEvent.change(editor.getByLabelText("Название"), { target: { value: "Протокол" } });
  const file = new File(["%PDF-"], "protocol.pdf", { type: "application/pdf" });
  const pick = () => fireEvent.change(editor.getByLabelText("Файл документа"), { target: { files: [file] } });
  pick();
  expect(editor.getByTitle(file.name)).toHaveAttribute("src", "blob:document-preview");
  fireEvent.click(editor.getByRole("button", { name: "Убрать файл" }));
  expect(editor.queryByTitle(file.name)).toBeNull();
  pick();
  fireEvent.click(editor.getByRole("button", { name: "Сохранить" }));
  await editor.findByText(/Карточка создана/);
  fireEvent.click(editor.getByRole("button", { name: "Сохранить" }));
  await screen.findByRole("button", { name: "Файл версии 1" });
  expect(creations).toBe(1);
  expect(versions).toBe(2);
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/file/upload", { method: "POST", file });
});

it("открывает вложение из реестра без права удаления", async () => {
  const replace = vi.fn();
  vi.stubGlobal("open", vi.fn(() => ({ location: { replace } })));
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/files/f/url"
    ? { url: "https://example.org/file.pdf" }
    : { items: [{ id: "d", title: "План", attachment_id: "f" }, { id: "e", title: "Без файла" }], total: 2 });
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Открыть файл «План»" }));
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("https://example.org/file.pdf"));
  expect(screen.queryByRole("button", { name: "Открыть файл «Без файла»" })).toBeNull();
});
