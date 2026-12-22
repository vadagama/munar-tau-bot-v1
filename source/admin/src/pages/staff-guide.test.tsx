import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { StaffGuidePage } from "./staff-guide";

const state = vi.hoisted(() => ({ roles: ["administrator"] }));
vi.mock("../lib/identity", async load => ({
  ...await load<typeof import("../lib/identity")>(),
  useCabinetIdentity: () => ({ roles: state.roles }),
}));
vi.mock("@munar/client/supabase", () => ({ getSupabase: () => null }));
vi.mock("@munar/client/api", () => ({ apiFetch: vi.fn() }));
import { apiFetch } from "@munar/client/api";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
it("открывает защищённую тему в самой странице, сохраняет ссылки и поиск", async () => {
  state.roles = ["administrator"];
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.mocked(apiFetch).mockResolvedValue({
    articles: '<article id="tasks"><h1>Задания</h1><p>Приёмка результата</p></article>',
    markers: {},
  });
  const { container } = render(<MemoryRouter initialEntries={["/guide#tasks"]}><StaffGuidePage /></MemoryRouter>);
  const article = await screen.findByRole("article");
  expect(within(article).getByText("Приёмка результата")).toBeVisible();
  expect(container.querySelector("iframe")).toBeNull();
  fireEvent.click(screen.getAllByRole("link", { name: "Все темы" })[0]!);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "приемка" } });
  fireEvent.click(screen.getByRole("link", { name: "Задания" }));
  expect(await screen.findByRole("heading", { name: "Задания" })).toBeVisible();
  expect(apiFetch).toHaveBeenCalledTimes(1);
});
it("не загружает текст при прямом переходе без роли сотрудника", () => {
  state.roles = [];
  render(<MemoryRouter initialEntries={["/guide#tasks"]}><StaffGuidePage /></MemoryRouter>);
  expect(screen.getByText("Руководство доступно сотрудникам ОСИ.")).toBeVisible();
  expect(apiFetch).not.toHaveBeenCalled();
});
