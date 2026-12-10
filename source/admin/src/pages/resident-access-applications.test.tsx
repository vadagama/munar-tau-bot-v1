import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResidentApplications } from "../../../resident/src/access-applications";
import { apiFetch } from "../lib/api";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
