import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResidentHome } from "../../../resident/src/shell";
import { isAllowedFileUrl } from "../../../resident/src/file-url";
import { ResidentPublications } from "../../../resident/src/publications";
import { apiFetch } from "@munar/client/api";

vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const id = "65f34c43-3ee9-4c6f-9968-fc481fff69ab";
const base = "/v1/resident/community/publications";
const item = { id, title: "Ремонт двора", body: "Заменили покрытие", published_at: "2026-12-18T10:00:00Z" };

it("PUB-01: после доступов есть ссылка на список с заголовком и описанием", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [item], premises: [] });
  render(<ResidentHome lang="ru" />);
  const access = screen.getByRole("link", { name: /Доступы и приглашения/ });
  expect(access.nextElementSibling).toHaveAttribute("href", "#publications");
  cleanup();
  render(<ResidentPublications route="#publications" lang="ru" />);
  const link = await screen.findByRole("link", { name: /Ремонт двора/ });
  expect(link).toHaveAttribute("href", "#publications/" + id);
  expect(link.textContent).toBe(item.title + item.body);
  expect(apiFetch).toHaveBeenCalledWith(base, { redirectOnUnauthorized: false });
});

it("PUB-01: фотография открывается в просмотрщике через ссылку публикации", async () => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });

  vi.mocked(apiFetch).mockResolvedValueOnce({ ...item, kind: "work_report", files: [
    { id: "photo", filename: "Двор.jpg", mime: "image/jpeg" },
  ] }).mockResolvedValueOnce({ url: "https://example.org/photo" });
  render(<ResidentPublications route={"#publications/" + id} lang="ru" />);
  const tile = await screen.findByRole("button", { name: /Просмотреть: Двор.jpg/ });
  const dialog = screen.getByRole("dialog", { hidden: true });
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", "") });
  fireEvent.click(tile);
  expect(await screen.findByAltText("Двор.jpg")).toHaveAttribute("src", "https://example.org/photo");
  expect(apiFetch).toHaveBeenLastCalledWith(base + "/" + id + "/files/photo/url", { redirectOnUnauthorized: false });
});

it("PUB-03: показаны только документы текущего финансового выпуска", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ ...item, kind: "financial_report", financial_version_id: "current",
    financial_versions: [
      { id: "old", documents: [{ title: "Старый", attachment_id: "old" }] },
      { id: "current", documents: [{ title: "Баланс", attachment_id: "new", mime: "application/pdf" }] },
    ] });
  render(<ResidentPublications route={"#community/publications/" + id} lang="ru" />);
  expect(await screen.findByRole("button", { name: /Баланс/ })).toBeInTheDocument();
  expect(screen.queryByText("Старый")).toBeNull();
  expect(screen.getByRole("link", { name: "Назад" })).toHaveAttribute("href", "#notices");
});

it("FIL-02: житель открывает HTTP-ссылки S3 только на своём локальном стенде", () => {
  const local = "http://127.0.0.1:55323";
  try {
    vi.stubEnv("VITE_LOCAL_S3_ORIGIN", local);
    vi.stubEnv("MODE", "stand");
    expect(isAllowedFileUrl(local + "/files-resident/doc")).toBe(true);
    expect(isAllowedFileUrl("http://127.0.0.1:55321/doc")).toBe(false);
    expect(isAllowedFileUrl("http://example.com/doc")).toBe(false);
    vi.stubEnv("MODE", "production");
    expect(isAllowedFileUrl(local + "/files-resident/doc")).toBe(false);
    expect(isAllowedFileUrl("https://example.com/doc")).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});
