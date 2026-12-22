import { useEffect, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResidentApplications } from "../../../resident/src/access-applications";
import { apiFetch } from "@munar/client/api";

vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
  localStorage.clear();
});

function ApplicationsRoute() {
  const [route, setRoute] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setRoute(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return <ResidentApplications key={route} initialRoute={route} lang="ru" />;
}

const exampleId = "56565656-5656-4656-8656-565656565656";

it.each([false, true])("группирует заявки и показывает паркинг при настроенном назначении: %s", async configured => {
  vi.mocked(apiFetch).mockResolvedValue({
    kinds: ["gate_opening", "permanent_vehicle", "entrance_pass", "cleaning", ...(configured ? ["parking_access"] : [])],
    premises: [{ id: "space", label: "Место 17" }], barriers: [], self_id: "self", recipients: [],
  });
  window.location.hash = "#applications/new";
  render(<ApplicationsRoute />);

  const temporary = within(await screen.findByRole("region", { name: "Временный доступ" }));
  expect(temporary.getByRole("link", { name: "Заявка на открытие шлагбаума" })).toBeInTheDocument();
  const permanent = within(screen.getByRole("region", { name: "Постоянный доступ" }));
  expect(permanent.getByRole("link", { name: "Постоянный доступ в ЖК" })).toBeInTheDocument();
  expect(permanent.getByRole("link", { name: "Постоянный доступ в подъезд" })).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Услуги" })).getByRole("link", { name: "Клининг" })).toBeInTheDocument();

  if (configured) {
    fireEvent.click(permanent.getByRole("link", { name: "Постоянный доступ на паркинг" }));
    expect(await screen.findByRole("option", { name: "Место 17" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeEnabled();
  } else {
    expect(permanent.getByRole("button", { name: "Постоянный доступ на паркинг" })).toBeDisabled();
    expect(permanent.queryByText("Приём заявок пока недоступен")).toBeNull();
  }
});

it("отображает все базовые виды без назначений неактивными и блокирует отправку по прямой ссылке", async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    kinds: [], premises: [], barriers: [], recipients: [], self_id: "resident",
  });
  window.location.hash = "#applications/new";
  render(<ApplicationsRoute />);

  const labels = [
    "Заявка на открытие шлагбаума", "Постоянный доступ в ЖК", "Постоянный доступ на паркинг",
    "Постоянный доступ в подъезд", "Клининг",
  ];
  for (const name of labels) {
    expect(await screen.findByRole("button", { name })).toBeDisabled();
    expect(screen.queryByRole("link", { name })).toBeNull();
  }
  expect(screen.queryByText(/приём заявок пока недоступен/i)).toBeNull();

  window.location.hash = "#applications/new/gate_opening";
  expect(await screen.findByText("Для этого вида заявки ещё не назначен дежурный.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeDisabled();
});

it("подставляет номер из истории и запоминает новый после отправки для того же жителя", async () => {
  let residentId = "resident-a";
  const base = "/v1/resident/access-applications";
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path.endsWith("/context")) return {
      kinds: ["gate_opening", "permanent_vehicle"], self_id: residentId, premises: [],
      barriers: [{ id: "barrier", name: "Главный въезд" }], recipients: [],
    };
    if (path === base) return { items: residentId === "resident-a" && options?.query?.archive === "true"
      ? [{ state: "closed", plate_number: "217 ABC 02" }]
      : [] };
    if (path.endsWith("/drafts")) return { id: exampleId, version: 1 };
    if (path === `${base}/${exampleId}`) return {
      id: exampleId, kind: "gate_opening", state: "new", actions: [], files: [], messages: [],
    };
    return {};
  });
  window.location.hash = "#applications/new/gate_opening";
  const first = render(<ApplicationsRoute />);
  await screen.findByRole("option", { name: "217 ABC 02" });
  fireEvent.change(screen.getByRole("combobox", { name: "Ранее использованные госномера" }), { target: { value: "217 ABC 02" } });
  expect(screen.getByRole("textbox", { name: "Госномер" })).toHaveValue("217 ABC 02");
  fireEvent.change(screen.getByRole("combobox", { name: "Ограждение" }), { target: { value: "barrier" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Госномер" }), { target: { value: "121 DEF 01" } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));
  await waitFor(() => expect(window.location.hash).toBe(`#applications/${exampleId}`));
  first.unmount();

  window.location.hash = "#applications/new/permanent_vehicle";
  const second = render(<ApplicationsRoute />);
  expect(await screen.findByRole("option", { name: "121 DEF 01" })).toBeInTheDocument();
  second.unmount();

  residentId = "resident-b";
  render(<ApplicationsRoute />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeEnabled());
  expect(screen.queryByRole("combobox", { name: "Ранее использованные госномера" })).toBeNull();
});

it("показывает свой вид и отправляет обязательный комментарий для его базового сценария", async () => {
  const id = "44444444-4444-4444-8444-444444444444";
  vi.mocked(apiFetch).mockImplementation(async (path, req) => {
    if (path.endsWith("/context")) return {
      kinds: ["gate_opening"],
      variants: [{ id, name: "Гостевой паркинг", kind: "parking_access", comment_mode: "required", track_mode: "hidden" }],
      premises: req?.query?.variant_id ? [{ id: "space", label: "Место 17" }] : [], barriers: [],
      self_id: "self", recipients: [{ id: "self", full_name: "Заявитель" }],
    };
    if (path.endsWith("/drafts")) return { id: exampleId, version: 1 };
    if (path.endsWith(`/${exampleId}`)) return { id: exampleId, kind: "parking_access", state: "new", files: [], messages: [], actions: [] };
    return { items: [], has_more: false };
  });
  render(<ApplicationsRoute />);
  fireEvent.click(screen.getByRole("button", { name: "Новая заявка" }));
  fireEvent.click(await screen.findByRole("link", { name: "Гостевой паркинг" }));
  await screen.findByRole("option", { name: "Место 17" });
  fireEvent.change(screen.getByLabelText("Парковочное место"), { target: { value: "space" } });
  fireEvent.change(screen.getByLabelText("Госномер"), { target: { value: "123 ABC 02" } });
  const comment = screen.getByLabelText("Комментарий");
  expect(comment).toBeRequired();
  fireEvent.change(comment, { target: { value: "Гость приедет вечером" } });
  const save = screen.getByRole("button", { name: "Отправить заявку" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/resident/access-applications/drafts",
    expect.objectContaining({ method: "POST", body: expect.objectContaining({
      kind: "parking_access", variant_id: id, applicant_comment: "Гость приедет вечером", premises_id: "space",
    }) })));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(`/v1/resident/access-applications/${exampleId}/submit`,
    expect.objectContaining({ method: "POST", body: { expected_version: 1 } })));
});

it("ZAY-01: клиент открывает заявку из бота с тем же номером и результатом", async () => {
  const item = { id: exampleId, number: "ТЗА-26-00001", state: "awaiting_confirmation", kind: "entrance_pass" };
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path.endsWith(`/${exampleId}`)) return {
      ...item, version: 3, recipient_name: "Алия", entrance: "1", files: [],
      actions: ["message", "request_cancel", "confirm", "return"], messages: [{ id: "result", author_name: "ОСИ", text: "Пропуск готов." }],
    };
    return { items: [item], has_more: false };
  });
  render(<ApplicationsRoute />);
  fireEvent.click(await screen.findByRole("link", { name: /ТЗА-26-00001/ }));
  expect(await screen.findByRole("heading", { name: "ТЗА-26-00001" })).toBeInTheDocument();
  expect(screen.getByText("Пропуск готов.")).toBeInTheDocument();
  const buttons = within(screen.getByRole("region", { name: "Сейчас по процессу" })).getAllByRole("button");
  expect(buttons.map(button => button.textContent)).toEqual([
    "Подтвердить результат", "Написать", "Запросить отмену", "Вернуть на доработку",
  ]);
  const confirmButton = screen.getByRole("button", { name: "Подтвердить результат" });
  expect(confirmButton).toHaveAttribute("data-variant", "default");
  fireEvent.click(confirmButton);
  fireEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(`/v1/resident/access-applications/${exampleId}/actions`,
    expect.objectContaining({ method: "POST", body: { action: "confirm", expected_version: 3, text: "" } })));
});

it("ZAY-02: клиент загружает фотографию при отправке начатого пропуска", async () => {
  const app = { id: exampleId, state: "draft", kind: "entrance_pass", version: 1 };
  let complete = false;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/files/upload-url") return { attachment_id: "photo" };
    if (path === "/v1/files/photo/complete") { complete = true; return {}; }
    if (path === `/v1/resident/access-applications/${exampleId}`) return {
      ...app, actions: [], messages: [], files: complete ? [{ id: "photo", filename: "photo.png", status: "complete" }] : [],
    };
    return { items: [app], has_more: false };
  });
  render(<ApplicationsRoute />);
  fireEvent.click(await screen.findByRole("link", { name: /Не отправлено/ }));
  expect(await screen.findByRole("button", { name: "Отправить заявку" })).toBeDisabled();
  const file = new File(["mock"], "photo.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Прикрепить файлы", { selector: "input" }), { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(`/v1/resident/access-applications/${exampleId}/submit`,
    expect.objectContaining({ method: "POST", body: { expected_version: 1 } })));
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/photo/upload", { redirectOnUnauthorized: false, method: "POST", file });
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/photo/complete", { redirectOnUnauthorized: false, method: "POST" });
});

it.each([null, "Вымыть пол на третьем этаже"])("сохраняет клининг со зданием и описанием %s, принимает видео", async description => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/context")) return {
      kinds: ["gate_opening", "cleaning"], buildings: [{ id: "building", label: "Дом 7" }],
      premises: [], recipients: [], barriers: [],
    };
    if (path.endsWith("/drafts")) return { id: exampleId, version: 1 };
    if (path.endsWith("/upload-url")) return { attachment_id: "video" };
    if (path.includes("/v1/files/video/")) return {};
    if (path.endsWith(`/${exampleId}`)) return {
      id: exampleId, kind: "cleaning", state: "new", files: [], actions: [], messages: [],
    };
    return { items: [], has_more: false };
  });
  render(<ApplicationsRoute />);
  fireEvent.click(screen.getByRole("button", { name: "Новая заявка" }));
  fireEvent.click(await screen.findByRole("link", { name: "Клининг" }));
  await screen.findByRole("option", { name: "Дом 7" });
  fireEvent.change(screen.getByLabelText("Здание"), { target: { value: "building" } });
  const comment = screen.getByLabelText("Описание (необязательно)");
  expect(comment).not.toBeRequired();
  if (description) fireEvent.change(comment, { target: { value: description } });
  expect(screen.queryByLabelText("Госномер")).toBeNull();
  expect(screen.queryByLabelText("Получатель")).toBeNull();
  const save = screen.getByRole("button", { name: "Отправить заявку" });
  await waitFor(() => expect(save).toBeEnabled());
  const file = new File(["mock"], "cleaning.mp4", { type: "video/mp4" });
  fireEvent.change(screen.getByLabelText("Фото или видео (необязательно)"), { target: { files: [file] } });
  fireEvent.click(save);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/resident/access-applications/drafts", expect.objectContaining({
    method: "POST", body: { kind: "cleaning", target_building_id: "building", applicant_comment: description,
      expected_version: undefined },
  })));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/files/video/complete", { redirectOnUnauthorized: false, method: "POST" }));
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/video/upload", { redirectOnUnauthorized: false, method: "POST", file });
});

it("подаёт новый пропуск с фотографией и повторяет отправку без повторной загрузки", async () => {
  const base = "/v1/resident/access-applications";
  const submitPath = `${base}/${exampleId}/submit`;
  let attempts = 0;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/context")) return {
      kinds: ["entrance_pass"], buildings: [{ id: "building", label: "Дом 7" }],
      premises: [], barriers: [], self_id: "self", recipients: [{ id: "self", full_name: "Заявитель" }],
    };
    if (path === submitPath && ++attempts === 1) throw new Error("Временный сбой");
    if (path.endsWith("/drafts")) return { id: exampleId, version: 1 };
    if (path === "/v1/files/upload-url") return { attachment_id: "photo" };
    if (path === `${base}/${exampleId}`) return { id: exampleId, kind: "entrance_pass", state: "new", files: [], messages: [], actions: [] };
    return { items: [], has_more: false };
  });
  window.location.hash = "#applications/new/entrance_pass";
  render(<ApplicationsRoute />);
  await screen.findByRole("option", { name: "Дом 7" });
  fireEvent.change(screen.getByLabelText("Здание"), { target: { value: "building" } });
  await screen.findByRole("option", { name: "Для себя" });
  const submit = screen.getByRole("button", { name: "Отправить заявку" });
  expect(submit).toBeDisabled();
  const file = new File(["mock"], "photo.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Прикрепить файлы", { selector: "input" }), { target: { files: [file] } });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await screen.findByText("Временный сбой");
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await waitFor(() => expect(window.location.hash).toBe(`#applications/${exampleId}`));
  const calls = vi.mocked(apiFetch).mock.calls;
  const paths = calls.map(([path]) => path);
  expect(paths.filter(path => path.endsWith("/drafts") || path.startsWith("/v1/files/") || path === submitPath)).toEqual([
    `${base}/drafts`, "/v1/files/upload-url", "/v1/files/photo/upload", "/v1/files/photo/complete", submitPath, submitPath,
  ]);
  const submissions = calls.filter(([path]) => path === submitPath);
  expect(submissions[0]?.[1]?.idempotencyKey).toBeTruthy();
  expect(submissions[1]?.[1]?.idempotencyKey).toBe(submissions[0]?.[1]?.idempotencyKey);
});

it("ZAY-03: показывает процесс, описание и переписку и отправляет ответ на уточнение", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path.endsWith(exampleId) ? {
    id: exampleId, kind: "gate_opening", number: "ЗА-26-00017", state: "need_clarification", version: 4,
    submitted_at: "2026-12-19T16:52:00Z", reaction_due_at: "2026-12-19T16:57:00Z",
    assignee_name: "Дежурный", barrier_name: "Шлагбаум 1", plate_number: "220 BK 05", files: [],
    messages: [{ id: "question", author_name: "Дежурный", text: "Какой номер авто?", created_at: "2026-12-19T17:16:00Z" }],
    actions: ["message", "answer"],
  } : { favorited: false });
  render(<ResidentApplications lang="ru" initialRoute={`#applications/${exampleId}`} />);
  expect(await screen.findByText("Исполнитель: Дежурный")).toBeInTheDocument();
  expect(screen.getByText(/21:52/)).toBeInTheDocument();
  const process = within(screen.getByRole("region", { name: "Сейчас по процессу" }));
  expect(process.getByText(/21:57/)).toBeInTheDocument();
  expect(process.queryByRole("combobox")).toBeNull();
  expect(screen.getByRole("region", { name: "Описание" })).toHaveTextContent("220 BK 05");
  expect(screen.getByRole("region", { name: "Переписка" })).toHaveTextContent("22:16");
  fireEvent.click(process.getByRole("button", { name: "Ответить на уточнение" }));
  fireEvent.change(process.getByRole("textbox"), { target: { value: "220 BK 05" } });
  fireEvent.click(process.getByRole("button", { name: "Отправить" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(`/v1/resident/access-applications/${exampleId}/actions`,
    expect.objectContaining({ method: "POST", body: { action: "answer", expected_version: 4, text: "220 BK 05" } })));
});
