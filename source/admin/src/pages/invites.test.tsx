import { findButton, getButton } from "../test/buttons";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InvitesPage } from "./invites";
import { apiFetch } from "@munar/client/api";
vi.mock("@munar/client/api", async (original) => ({ ...await original<typeof import("@munar/client/api")>(), apiFetch: vi.fn() }));

const invite = {
  id: "inv-1",
  created_at: "2026-10-23T10:00:00Z",
  expires_at: "2026-10-25T10:00:00Z",
  status: "active",
  role: "tenant",
  kind: "apartment",
  number: "5",
  building_code: "107/1",
  created_by_name: "Олег Краснов",
  created_by_telegram: "oleg_san_krasnov",
};
beforeEach(() => {

  vi.mocked(apiFetch).mockImplementation(async (path) =>
    path === "/v1/registrations/invites" ? { items: [invite] } : { items: [] },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("приглашения: Telegram пригласившего в таблице, поиск по нему", async () => {
  render(<InvitesPage />);
  expect(await screen.findByText("Олег Краснов")).toBeInTheDocument();
  const link = screen.getByRole("link", { name: "@oleg_san_krasnov" });
  expect(link).toHaveAttribute("href", "https://t.me/oleg_san_krasnov");
  const search = screen.getByRole("searchbox", { name: "Поиск приглашений" });
  fireEvent.change(search, { target: { value: "@oleg_san" } });
  expect(screen.getByText("Олег Краснов")).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "нет такого" } });
  expect(screen.getByText("По выбранным условиям ничего не найдено")).toBeInTheDocument();
  expect(screen.queryByText("Олег Краснов")).toBeNull();
});

it("приглашение без Telegram-имени показывает прочерк", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path) =>
    path === "/v1/registrations/invites"
      ? { items: [{ ...invite, created_by_telegram: null }] }
      : { items: [] },
  );
  render(<InvitesPage />);
  expect(await screen.findByText("Олег Краснов")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
});

it("сотрудник создаёт ссылку от своего имени, копирует и отзывает её", async () => {
  const own = { ...invite, id: "own", link: "https://t.me/test_bot?start=invite_abc" };
  let issued = false;
  let revoked = false;
  vi.mocked(apiFetch).mockImplementation(async (path, request) => {
    if (path === "/v1/registry/invites") {
      expect(request).toMatchObject({ method: "POST", idempotencyKey: expect.any(String), body: {} });
      issued = true;
      return own;
    }
    if (path === "/v1/registry/invites/own/revoke") {
      expect(request).toMatchObject({ method: "POST", idempotencyKey: expect.any(String) });
      revoked = true;
      return { id: own.id };
    }
    return { items: [invite, ...(issued ? [{ ...own, status: revoked ? "revoked" : "active", link: revoked ? null : own.link }] : [])] };
  });
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  try {
    render(<InvitesPage />);
    fireEvent.click(await findButton("Создать приглашение", screen, { enabled: true }));
    expect(await screen.findByLabelText("Одноразовая ссылка для регистрации жильца")).toHaveValue(own.link);
    expect(screen.getByRole("link", { name: "Открыть в Telegram" })).toHaveAttribute("href", own.link);
    fireEvent.click(getButton("Скопировать ссылку"));
    expect(await screen.findByText("Ссылка скопирована.")).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(own.link);
    fireEvent.click(screen.getByRole("button", { name: /Закрыть/ }));
    fireEvent.click(await findButton("Показать ссылку"));
    fireEvent.click(getButton("Отозвать приглашение"));
    expect(await screen.findByText("Отозвано")).toBeVisible();
    expect(screen.queryByText("Показать ссылку")).toBeNull();
  } finally { vi.unstubAllGlobals(); }
});

it("при сетевой ошибке повторяет создание с тем же ключом", async () => {
  const keys: (string | undefined)[] = [];
  vi.mocked(apiFetch).mockImplementation(async (path, request) => {
    if (path === "/v1/registry/invites") {
      keys.push(request?.idempotencyKey);
      if (keys.length === 1) throw new Error("Нет связи");
      return { id: "retry", link: "https://t.me/test_bot?start=invite_fixture", expires_at: invite.expires_at };
    }
    return { items: [] };
  });
  render(<InvitesPage />);
  fireEvent.click(await findButton("Создать приглашение", screen, { enabled: true }));
  expect(await screen.findByText("Нет связи")).toBeVisible();
  fireEvent.click(getButton("Создать приглашение"));
  expect(await screen.findByRole("dialog")).toBeVisible();
  expect(keys).toEqual([expect.any(String), keys[0]]);
});
