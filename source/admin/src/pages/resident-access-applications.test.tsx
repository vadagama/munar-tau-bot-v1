import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResidentApplications } from "../../../resident/src/access-applications";
import { apiFetch } from "../lib/api";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("показывает свой вид и отправляет обязательный комментарий для его базового сценария", async () => {
  const id = "44444444-4444-4444-8444-444444444444";
  vi.mocked(apiFetch).mockImplementation(async (path, req) => {
    if (path.endsWith("/context")) return {
      kinds: ["gate_opening"],
      variants: [{ id, name: "Гостевой паркинг", kind: "parking_access", comment_mode: "required", track_mode: "hidden" }],
      premises: req?.query?.variant_id ? [{ id: "space", label: "Место 17" }] : [], barriers: [],
      self_id: "self", recipients: [{ id: "self", full_name: "Заявитель" }],
    };
    if (path.endsWith("/drafts")) return { id: "saved" };
    if (path.endsWith("/saved")) return { kind: "parking_access", state: "draft", files: [], messages: [], actions: [] };
    return { items: [], has_more: false };
  });
  render(<ResidentApplications lang="ru" />);
  fireEvent.click(screen.getByRole("button", { name: "Новая заявка" }));
  await screen.findByRole("option", { name: "Гостевой паркинг" });
  fireEvent.change(screen.getByLabelText("Вид заявки"), { target: { value: id } });
  await screen.findByRole("option", { name: "Место 17" });
  fireEvent.change(screen.getByLabelText("Парковочное место"), { target: { value: "space" } });
  fireEvent.change(screen.getByLabelText("Госномер"), { target: { value: "123 ABC 02" } });
  const comment = screen.getByLabelText("Комментарий");
  expect(comment).toBeRequired();
  fireEvent.change(comment, { target: { value: "Гость приедет вечером" } });
  const save = screen.getByRole("button", { name: "Сохранить черновик" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/resident/access-applications/drafts",
    expect.objectContaining({ method: "POST", body: expect.objectContaining({
      kind: "parking_access", variant_id: id, applicant_comment: "Гость приедет вечером", premises_id: "space",
    }) })));
});

it("ZAY-01: клиент открывает заявку из бота с тем же номером и результатом", async () => {
  const item = { id: "shared", number: "ТЗА-26-00001", state: "awaiting_confirmation", kind: "entrance_pass" };
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path.endsWith("/shared")) return {
      ...item, version: 3, recipient_name: "Алия", entrance: "1", files: [],
      actions: ["confirm", "return"], messages: [{ id: "result", author_name: "ОСИ", text: "Пропуск готов." }],
    };
    return { items: [item], has_more: false };
  });
  render(<ResidentApplications lang="ru" />);
  fireEvent.click(await screen.findByRole("button", { name: /ТЗА-26-00001/ }));
  expect(await screen.findByRole("heading", { name: "ТЗА-26-00001" })).toBeInTheDocument();
  expect(screen.getByText("Пропуск готов.")).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Подтвердить результат" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Действие"), { target: { value: "confirm" } });
  fireEvent.click(screen.getByRole("button", { name: "Подтвердить результат" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/resident/access-applications/shared/actions",
    expect.objectContaining({ method: "POST", body: { action: "confirm", expected_version: 3, text: "" } })));
});

it("ZAY-02: клиент загружает фотографию к общему черновику до отправки пропуска", async () => {
  const app = { id: "draft", state: "draft", kind: "entrance_pass", version: 1 };
  let complete = false;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/files/upload-url") return { attachment_id: "photo" };
    if (path === "/v1/files/photo/complete") { complete = true; return {}; }
    if (path === "/v1/resident/access-applications/draft") return {
      ...app, actions: [], messages: [], files: complete ? [{ id: "photo", filename: "photo.png", status: "complete" }] : [],
    };
    return { items: [app], has_more: false };
  });
  render(<ResidentApplications lang="ru" />);
  fireEvent.click(await screen.findByRole("button", { name: /Черновик/ }));
  expect(await screen.findByRole("button", { name: "Отправить заявку" })).toBeDisabled();
  const file = new File(["mock"], "photo.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Фотография получателя"), { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "Загрузить изображение" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeEnabled());
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/photo/upload", { method: "POST", file });
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/photo/complete", { method: "POST" });
});

it.each([null, "Вымыть пол на третьем этаже"])("сохраняет клининг со зданием и описанием %s, принимает видео", async description => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.endsWith("/context")) return {
      kinds: ["gate_opening", "cleaning"], buildings: [{ id: "building", label: "Дом 7" }],
      premises: [], recipients: [], barriers: [],
    };
    if (path.endsWith("/drafts")) return { id: "cleaning-draft" };
    if (path.endsWith("/upload-url")) return { attachment_id: "video" };
    if (path.includes("/v1/files/video/")) return {};
    if (path.endsWith("/cleaning-draft")) return {
      id: "cleaning-draft", kind: "cleaning", state: "draft", files: [], actions: [], messages: [],
    };
    return { items: [], has_more: false };
  });
  render(<ResidentApplications lang="ru" />);
  fireEvent.click(screen.getByRole("button", { name: "Новая заявка" }));
  await screen.findByRole("option", { name: "Клининг" });
  fireEvent.change(screen.getByLabelText("Вид заявки"), { target: { value: "cleaning" } });
  await screen.findByRole("option", { name: "Дом 7" });
  fireEvent.change(screen.getByLabelText("Здание"), { target: { value: "building" } });
  const comment = screen.getByLabelText("Описание (необязательно)");
  expect(comment).not.toBeRequired();
  if (description) fireEvent.change(comment, { target: { value: description } });
  expect(screen.queryByLabelText("Госномер")).toBeNull();
  expect(screen.queryByLabelText("Получатель")).toBeNull();
  const save = screen.getByRole("button", { name: "Сохранить черновик" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/resident/access-applications/drafts", expect.objectContaining({
    method: "POST", body: { kind: "cleaning", target_building_id: "building", applicant_comment: description,
      expected_version: undefined },
  })));
  expect(await screen.findByRole("button", { name: "Отправить заявку" })).toBeEnabled();
  const file = new File(["mock"], "cleaning.mp4", { type: "video/mp4" });
  fireEvent.change(screen.getByLabelText("Фото или видео (необязательно)"), { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "Загрузить файл" }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/files/video/complete", { method: "POST" }));
  expect(apiFetch).toHaveBeenCalledWith("/v1/files/video/upload", { method: "POST", file });
});
