import { getButton,findButton } from "../test/buttons";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PublicationsPage } from "./publications";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { PAGE_REFRESH_EVENT } from "@munar/client/use-page-refresh";
vi.mock("@munar/client/api", async importOriginal => ({
  ...await importOriginal<typeof import("@munar/client/api")>(), apiFetch: vi.fn(),
}));
vi.mock("../lib/identity", () => ({ useCabinetIdentity: () => ({ roles: ["chairman"], identity: { id: "person" } }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const card = { id: "pub", title: "Сентябрь", body: "Отчёт", kind: "financial_report", state: "pending_approval", version: 3, financial_versions: [], can_manage: true, can_approve: true };
it.each([false, true])("создаёт объявление и выбирает аудиторию по очереди или всеми домами (старый API: %s)", async legacy => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method) return { id: "pub" };
    if (legacy && ["/v1/registry/building-options", "/v1/registry/phases"].includes(path)) {
      throw new ApiClientError("NOT_FOUND", "Маршрут не найден", 404);
    }
    if (path === "/v1/registry/phases") return { items: [{ id: 3, name: "3-я очередь" }] };
    if (path === (legacy ? "/v1/registry/buildings" : "/v1/registry/building-options")) return { items: [
      { id: "phase-house", code: "Дом 1", construction_phase: 3 },
      { id: "other-house", code: "Дом 2", construction_phase: null },
    ] };
    if (path === "/v1/incidents/context") return { persons: [] };
    return { items: [], has_more: false };
  });
  render(<PublicationsPage />);
  fireEvent.click(getButton("Создать публикацию"));
  const editor = within(await screen.findByRole("region", { name: "Новая публикация" }));
  const phase = await editor.findByRole("button", { name: "3-я очередь" });
  expect(editor.queryByText("Маршрут не найден")).not.toBeInTheDocument();
  const all = editor.getByRole("button", { name: "Все" });
  expect(editor.queryByText(/Сообщение о взносах/)).not.toBeInTheDocument();
  fireEvent.click(phase);
  expect(phase).toHaveAttribute("aria-pressed", "true");
  expect(editor.getByText("Дом 1")).toBeInTheDocument();
  expect(editor.queryByText("Дом 2")).not.toBeInTheDocument();
  fireEvent.click(all);
  expect(all).toHaveAttribute("aria-pressed", "true");
  expect(editor.getByText("Дом 2")).toBeInTheDocument();
  fireEvent.change(editor.getByLabelText("Название"), { target: { value: "Объявление" } });
  fireEvent.change(editor.getByLabelText("Текст для жителей"), { target: { value: "Текст объявления" } });
  fireEvent.click(getButton("Создать публикацию", editor));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/publications", expect.objectContaining({
    method: "POST", body: expect.objectContaining({ building_ids: ["phase-house", "other-house"], requires_document: false }),
  })));
});
it("скрывает добавление документа-основания при создании планового отключения", async () => {
  vi.mocked(apiFetch).mockImplementation(async path =>
    path === "/v1/incidents/context" ? { persons: [] } : { items: [] }
  );
  render(<PublicationsPage />);
  fireEvent.click(getButton("Создать публикацию"));
  const editor = within(await screen.findByRole("region", { name: "Новая публикация" }));
  expect(editor.getByText("Добавить документ-основание")).toBeInTheDocument();
  fireEvent.mouseDown(editor.getByLabelText("Вид"));
  fireEvent.click(await screen.findByText("Плановое отключение"));
  expect(editor.queryByLabelText("Услуга")).not.toBeInTheDocument();
  expect(editor.queryByText("Добавить документ-основание")).not.toBeInTheDocument();
});
it("создаёт самостоятельный отчёт с фото и документом, повторяя загрузку без нового черновика", async () => {
  vi.stubGlobal("URL", class extends URL {
    static override createObjectURL() { return "blob:preview"; }
    static override revokeObjectURL() {}
  });
  let failedUpload = false;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/registry/building-options") return { items: [{ id: "house", code: "Дом 1" }] };
    if (path === "/v1/incidents/context") return { persons: [] };
    if (path === "/v1/publications" && options?.method === "POST") return { id: "pub" };
    if (path === "/v1/publications/pub") return { id: "pub", title: "Отчёт о работе", kind: "work_report", state: "draft" };
    if (path === "/v1/files/upload-url") {
      return { attachment_id: (options?.body as { filename: string }).filename.replace(/\.[^.]+$/, "") };
    }
    if (path === "/v1/files/pdf/upload" && !failedUpload) {
      failedUpload = true;
      throw new Error("Тестовый сбой");
    }
    return { items: [] };
  });
  render(<PublicationsPage />);
  fireEvent.click(getButton("Создать публикацию"));
  const editor = within(await screen.findByRole("region", { name: "Новая публикация" }));
  await vi.waitFor(() => expect(editor.getByRole("button", { name: "Все" })).toBeEnabled());
  fireEvent.mouseDown(editor.getByLabelText("Вид"));
  fireEvent.click(await screen.findByText("Отчёт о работе"));
  fireEvent.click(editor.getByRole("button", { name: "Все" }));
  expect(editor.queryByLabelText("Услуга")).not.toBeInTheDocument();
  expect(editor.queryByText("Добавить документ-основание")).toBeNull();
  expect(editor.queryByText("Принятая общая работа")).toBeNull();
  expect(editor.queryByLabelText("Название")).toBeNull();
  const input = editor.getByRole("button", { name: "Добавить фото или документы" }).parentElement!.querySelector("input")!;
  fireEvent.change(input, { target: { files: [
    new File(["image"], "photo.png", { type: "image/png" }),
    new File(["document"], "pdf.pdf", { type: "application/pdf" }),
    ...Array.from({ length: 10 }, (_file, i) => new File(["document"], `attachment-${i}.pdf`, { type: "application/pdf" })),
  ] } });
  expect(within(editor.getByRole("list", { name: "Файлы отчёта" })).getAllByRole("listitem")).toHaveLength(12);
  expect(editor.getByRole("button", { name: "Добавить фото или документы" })).toBeEnabled();
  fireEvent.click(editor.getByRole("button", { name: "Открыть фото photo.png" }));
  const preview = screen.getByRole("dialog", { name: "photo.png" });
  expect(within(preview).getByRole("img")).toHaveAttribute("src", "blob:preview");
  fireEvent.click(within(preview).getByRole("button", { name: "Закрыть" }));
  fireEvent.click(editor.getByRole("button", { name: "Создать публикацию" }));
  await editor.findByText(/Черновик сохранён/);
  fireEvent.click(editor.getByRole("button", { name: "Повторить сохранение" }));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/files/attachment-9/complete", { method: "POST" }));
  const creates = vi.mocked(apiFetch).mock.calls.filter(([path, options]) => path === "/v1/publications" && options?.method === "POST");
  expect(creates).toHaveLength(1);
  expect(creates[0]?.[1]?.body).toMatchObject({ kind: "work_report", building_ids: ["house"], requires_document: false });
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/files/photo/complete")).toHaveLength(1);
});

it("удаляет черновик только после отдельного подтверждения и закрывает карточку", async () => {
  const draft = { id: "draft", title: "Черновик объявления", kind: "announcement", state: "draft", version: 3, can_delete: true };
  let deleted = false;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/publications") return { items: deleted ? [] : [draft] };
    if (path === "/v1/publications/draft/transitions") { deleted = true; return { ...draft, state: "deleted" }; }
    return draft;
  });
  render(<PublicationsPage />);
  fireEvent.click(await findButton(draft.title));
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  const confirm = within(await screen.findByRole("region", { name: "Удалить черновик" }));
  expect(deleted).toBe(false);
  fireEvent.click(confirm.getByRole("button", { name: "Удалить черновик" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: draft.title })).toBeNull();
  expect(apiFetch).toHaveBeenCalledWith("/v1/publications/draft/transitions", expect.objectContaining({
    method: "POST", body: { action: "delete", expected_version: 3 }, idempotencyKey: expect.any(String),
  }));
});

it("переводит публикацию в архив без поля причины", async () => {
  const publication = { id: "released", title: "Опубликованное объявление", kind: "announcement", state: "published", version: 3 };
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/publications" ? { items: [publication] } : publication);
  render(<PublicationsPage />);
  fireEvent.click(await findButton(publication.title));
  fireEvent.click(await screen.findByRole("button", { name: "В архив" }));
  const panel = within(await screen.findByRole("region", { name: "В архив" }));
  expect(panel.queryByRole("textbox")).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "В архив" }));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/publications/released/transitions", expect.objectContaining({
    method: "POST", body: { action: "archive", expected_version: 3 },
  })));
});

it("показывает миниатюру фотографии и плитку документа в сохранённом отчёте", async () => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe() { this.callback([{ isIntersecting: true }] as IntersectionObserverEntry[], this as unknown as IntersectionObserver); }
    disconnect() {}
  });
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const report = { id: "report", title: "Отчёт о работе", body: "Ремонт завершён", kind: "work_report", state: "draft", files: [
    { id: "photo", filename: "photo.png", mime: "image/png" },
    { id: "doc", filename: "act.pdf", mime: "application/pdf" },
  ] };
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/publications") return { items: [report] };
    if (path === "/v1/publications/report/files/photo/url") return { url: "https://example.test/photo.png" };
    if (path === "/v1/publications/report/files/doc/url") return { url: "https://example.test/act.pdf" };
    return report;
  });
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Отчёт о работе"));
  const gallery = within(await screen.findByRole("list", { name: "Вложения публикации" }));
  const photo = gallery.getByRole("button", { name: "Открыть фото photo.png" });
  await vi.waitFor(() => expect(photo.querySelector("img")).toHaveAttribute("src", "https://example.test/photo.png"));
  expect(apiFetch).not.toHaveBeenCalledWith("/v1/publications/report/files/doc/url");
  fireEvent.click(photo);
  const preview = within(await screen.findByRole("dialog", { name: "photo.png" }));
  expect(preview.getByRole("img", { name: "photo.png" })).toBeVisible();
  fireEvent.click(preview.getByRole("button", { name: "Закрыть" }));
  fireEvent.click(gallery.getByRole("button", { name: "Открыть файл act.pdf" }));
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith("https://example.test/act.pdf", "_blank", "noopener,noreferrer"));
});

it("собирает финансовый выпуск из обязанности и выбранных проверенных версий", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method) return { id: "pub" };
    if (path === "/v1/publications") return { items: [] };
    if (path === "/v1/documents/version-options") return { items: [{ id: "report", document_id: "doc-report", title: "Основной отчёт", kind: "financial_report", audience: "owner", version: 1, signed: true }, { id: "basis", document_id: "doc-basis", title: "Решение совета", kind: "decision_basis", audience: "finance", version: 1, signed: true }], has_more: false };
    if (path === "/v1/financial-obligations") return { items: [{ id: "duty", publication_id: null, period_from: "2026-09-01", period_to: "2026-09-30" }], has_more: false };
    if (path === "/v1/financial-obligations/duty") return { id: "duty", period_from: "2026-09-01", period_to: "2026-09-30", building_ids: ["house"], rule_snapshot: { definition: { form_description: "Форма за сентябрь", report_signed_required: true, required_agreements: [{ code: "council", label: "Решение совета", kind: "decision_basis", signed_required: true }] } } };
    if (path === "/v1/registry/building-options") return { items: [{ id: "house", code: "Дом 1" }] };
    if (path === "/v1/common-works") return { items: [] };
    if (path === "/v1/incidents/context") return { persons: [] };
    return card;
 });
  render(<PublicationsPage />);
  fireEvent.click(getButton("Создать публикацию"));
  const editor = within(await screen.findByRole("region", { name: "Новая публикация" }));
  fireEvent.mouseDown(editor.getByLabelText("Вид"));
  fireEvent.click(await screen.findByText("Финансовый отчёт"));
  fireEvent.change(editor.getByLabelText("Название"), { target: { value: "Сентябрь" } });
  fireEvent.change(editor.getByLabelText("Текст для жителей"), { target: { value: "Отчёт за сентябрь" } });
  expect(editor.queryByLabelText("Служебная причина")).not.toBeInTheDocument();
  fireEvent.mouseDown(editor.getByLabelText("Обязанность по отчёту"));
  fireEvent.click(await screen.findByText("2026-09-01 — 2026-09-30"));
  fireEvent.mouseDown(await editor.findByLabelText("Проверенная версия финансового отчёта"));
  fireEvent.click(await screen.findByText("Основной отчёт · версия 1 · подписан"));
  fireEvent.mouseDown(editor.getByLabelText("Основание: Решение совета"));
  fireEvent.click(await screen.findByText("Решение совета · версия 1 · подписан"));
  fireEvent.click(within(screen.getByRole("region", { name: "Новая публикация" })).getByRole("button", { name: "Создать публикацию" }));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/publications", expect.objectContaining({ method: "POST", idempotencyKey: expect.any(String), body: expect.objectContaining({ kind: "financial_report", obligation_id: "duty", period_from: "2026-09-01", period_to: "2026-09-30", building_ids: ["house"], report_version_id: "report", basis_versions: [{ code: "council", document_version_id: "basis" }], disclosed_version_ids: ["report"], requires_document: true }) })));
  const createCall = vi.mocked(apiFetch).mock.calls.find(([path, options]) => path === "/v1/publications" && options?.method === "POST");
  expect(createCall?.[1]?.body).not.toHaveProperty("reason");
}, 15000);
it("фоновое обновление списка не отменяет открываемую карточку", async () => {
  let finish!: (value: typeof card) => void;
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/publications" ? { items: [card] } : new Promise(resolve => { finish = resolve; }));
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Сентябрь"));
  await act(async () => window.dispatchEvent(new Event(PAGE_REFRESH_EVENT)));
  await vi.waitFor(() => expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/publications")).toHaveLength(2));
  await act(async () => finish(card));
  expect(await screen.findByText("Комплект ещё не подготовлен.")).toBeInTheDocument();
});
it("серверные разрешения финансовой карточки ограничивают служебные действия", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/publications" ? { items: [card] } : { ...card, can_manage: false, can_approve: false });
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Сентябрь"));
  expect(await screen.findByText("Комплект ещё не подготовлен.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Разрешить/ })).not.toBeInTheDocument();
});
it("конфликт разрешения сохраняет служебную причину и основание внешнего согласования", async () => {
  let version = 3;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method) { version = 4; throw Object.assign(new Error("Конфликт"), { status: 409 }); }
    return path === "/v1/publications" ? { items: [card] } : { ...card, version };
 });
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Сентябрь"));
  fireEvent.click(await findButton("Разрешить финансовый выпуск"));
  fireEvent.change(screen.getByLabelText("Основание внешних согласований"), { target: { value: "Решение совета проверено" } });
  fireEvent.change(screen.getByLabelText("Служебная причина"), { target: { value: "Выпуск за сентябрь" } });
  fireEvent.click(within(screen.getByRole("region", { name: "Разрешить финансовый выпуск" })).getByRole("button", { name: "Разрешить финансовый выпуск" }));
  expect(await screen.findByText(/Карточка изменена другим пользователем/)).toBeInTheDocument();
  expect(screen.getByLabelText("Служебная причина")).toHaveValue("Выпуск за сентябрь");
  expect(screen.getByLabelText("Основание внешних согласований")).toHaveValue("Решение совета проверено");
}, 15000);
it("редактирование обычной публикации восстанавливает основание вне первой страницы выбора", async () => {
  const ordinary = { id: "pub", title: "Правила", body: "Текст", kind: "announcement", state: "draft", version: 2, requires_document: true, building_ids: ["house"], document_version_ids: ["basis"], document_versions: [{ id: "basis", document_id: "doc", title: "Утверждённые правила", version: 2, available: true }], document_selection_incomplete: true };
  vi.mocked(apiFetch).mockImplementation(async (path, request) => {
    if (request?.method) return ordinary;
    if (path === "/v1/publications") return { items: [ordinary] };
    if (path === "/v1/publications/pub") return ordinary;
    if (path === "/v1/registry/building-options") return { items: [{ id: "house", code: "Дом 1" }] };
    if (path === "/v1/incidents/context") return { persons: [] };
    return { items: [], has_more: false };
 });
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Правила"));
  fireEvent.click(await findButton("Редактировать"));
  const editor = within(await screen.findByRole("region", { name: "Редактирование публикации" }));
  expect(await editor.findByText("Утверждённые правила · версия 2")).toBeInTheDocument();
  fireEvent.change(editor.getByLabelText("Служебная причина"), { target: { value: "Уточнение текста" } });
  fireEvent.click(getButton("Сохранить изменения",editor));
  // Валидатор асинхронный: на загруженном CI-раннере перерисовка формы занимает дольше дефолтной секунды.
  expect(await editor.findByText("Подтвердите замену недоступных оснований", {}, { timeout: 4000 })).toBeInTheDocument();
  expect(vi.mocked(apiFetch).mock.calls.some(([, request]) => request?.method)).toBe(false);
  fireEvent.click(editor.getByLabelText("Заменить недоступные основания выбранным комплектом"));
  fireEvent.click(getButton("Сохранить изменения",editor));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/publications/pub", expect.objectContaining({ body: expect.objectContaining({ document_version_ids: ["basis"], reason: "Уточнение текста" }) })));
  const body = vi.mocked(apiFetch).mock.calls.find(([, request]) => request?.method)?.[1]?.body as Record<string, unknown>;
  expect(body).not.toHaveProperty("replace_unavailable_documents");
}, 15000);
it("недействительное закреплённое основание можно убрать и заменить проверенным", async () => {
  const ordinary = { id: "pub", title: "Правила", body: "Текст", kind: "announcement", state: "draft", version: 2, requires_document: true, building_ids: ["house"], document_version_ids: ["old"], document_versions: [{ id: "old", document_id: "doc", title: "Старое основание", version: 1, available: false }] };
  vi.mocked(apiFetch).mockImplementation(async (path, request) => {
    if (request?.method) return ordinary;
    if (path === "/v1/publications") return { items: [ordinary] };
    if (path === "/v1/publications/pub") return ordinary;
    if (path === "/v1/registry/building-options") return { items: [{ id: "house", code: "Дом 1" }] };
    if (path === "/v1/documents/version-options") return { items: [{ id: "new", document_id: "doc-new", title: "Новое основание", version: 2 }], has_more: false };
    if (path === "/v1/incidents/context") return { persons: [] };
    return { items: [], has_more: false };
 });
  render(<PublicationsPage />);
  fireEvent.click(await findButton("Правила"));
  fireEvent.click(await findButton("Редактировать"));
  const editor = within(await screen.findByRole("region", { name: "Редактирование публикации" }));
  fireEvent.click(await findButton("Убрать недействительное основание: Старое основание · версия 1",editor));
  fireEvent.mouseDown(editor.getByLabelText("Проверенные документальные основания"));
  fireEvent.click(await screen.findByText("Новое основание · версия 2"));
  fireEvent.change(editor.getByLabelText("Служебная причина"), { target: { value: "Заменено основание" } });
  fireEvent.click(getButton("Сохранить изменения",editor));
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/publications/pub", expect.objectContaining({ body: expect.objectContaining({ document_version_ids: ["new"] }) })));
}, 15000);

it("ищет по тексту на следующей странице и учитывает архив и дату Алматы", async () => {
  const item = { id: "active", title: "Ремонт", body: "Подъезд", kind: "announcement", state: "published", published_at: "2026-12-19T20:00:00Z" };
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path !== "/v1/publications") return { items: [] };
    if (options?.query?.offset) return { items: [item, { ...item, id: "old", title: "Старый ремонт", state: "archived" }] };
    return { items: [{ ...item, id: "other", title: "Собрание", body: "Совет" }], next_offset: 200 };
  });
  render(<PublicationsPage />);
  await screen.findByText("Ремонт");
  const search = screen.getByRole("searchbox", { name: "Поиск публикаций" });
  fireEvent.change(search, { target: { value: "ПОДЪЕЗД" } });
  fireEvent.keyDown(search, { key: "Enter" });
  expect(screen.queryByText("Собрание")).toBeNull();
  fireEvent.change(screen.getByLabelText("Дата публикации с"), { target: { value: "2026-12-20" } });
  expect(screen.getByText("Ремонт")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Архив" }));
  expect(screen.getByText("Старый ремонт")).toBeInTheDocument();
  expect(screen.queryByText("Ремонт")).toBeNull();
});
