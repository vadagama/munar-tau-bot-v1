import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PremisesInvite } from "../../../resident/src/premises-invite";
import { ApiClientError, apiFetch } from "../../../resident/src/api";

vi.mock("../../../resident/src/api", async importOriginal => ({
  ...await importOriginal<typeof import("../../../resident/src/api")>(),
  apiFetch: vi.fn(),
}));

const link = "https://t.me/munar_tau_user_bot?startapp=invite_" + "a".repeat(32);
const path = "/v1/resident/premises/invites";

beforeEach(() => vi.mocked(apiFetch).mockReset());
afterEach(cleanup);

it("подтверждает профиль по персональной ссылке одним нажатием", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ state: "confirm" }).mockResolvedValueOnce({ state: "accepted" });
  const onAccepted = vi.fn();
  render(<PremisesInvite lang="ru" invitationLink={link} onClose={vi.fn()} onAccepted={onAccepted} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(apiFetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Принять приглашение" }));
  await screen.findByText(/Приглашение принято/);
  expect(vi.mocked(apiFetch).mock.calls.map(([url, request]) => [url, request?.body])).toEqual([
    [path + "/preview", { link }],
    [path + "/accept", { link }],
  ]);
  expect(onAccepted).toHaveBeenCalledOnce();
});

it("по персональной ссылке показывает новому жителю анкету и ждёт согласия", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({
    state: "register", terms: { version: "terms-1", ru: "Условия", kk: "Шарттар" },
  }).mockResolvedValueOnce({ state: "accepted" });
  render(<PremisesInvite lang="ru" invitationLink={link} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Принять приглашение" }));
  fireEvent.change(await screen.findByLabelText("ФИО"), { target: { value: "Тестовый Житель" } });
  fireEvent.change(screen.getByLabelText("Телефон"), { target: { value: "+77010000000" } });
  const accept = screen.getByRole("button", { name: "Принять" });
  expect(accept).toBeDisabled();
  expect(apiFetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(accept);
  await screen.findByText(/Приглашение принято/);
  expect(apiFetch).toHaveBeenLastCalledWith(path + "/accept", expect.objectContaining({
    body: { link, full_name: "Тестовый Житель", phone_e164: "+77010000000", language: "ru",
      consent: true, terms_version: "terms-1" },
  }));
});

it("сообщает о недействительном персональном приглашении", async () => {
  vi.mocked(apiFetch).mockRejectedValueOnce(new ApiClientError("INVALID_TRANSITION", "", 409));
  render(<PremisesInvite lang="ru" invitationLink={link} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Принять приглашение" }));
  expect(await screen.findByText("Приглашение недоступно. Запросите новую ссылку.")).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(apiFetch).toHaveBeenCalledOnce();
});

it("позволяет ввести ссылку при входе без персонального приглашения", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ state: "confirm" });
  render(<PremisesInvite lang="ru" onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Ссылка-приглашение из Telegram"), { target: { value: link } });
  fireEvent.click(screen.getByRole("button", { name: "Проверить ссылку" }));
  expect(await screen.findByText("Принять приглашение с текущим профилем?")).toBeVisible();
  expect(apiFetch).toHaveBeenCalledOnce();
});
