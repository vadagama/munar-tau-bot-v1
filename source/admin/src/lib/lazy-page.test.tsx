import { Suspense } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { lazyPage } from "@munar/client/lazy-page";

afterEach(cleanup);

it("загружает раздел при открытии и передаёт параметры страницы", async () => {
  const load = vi.fn(async () => ({ title }: { title: string }) => <h1>{title}</h1>);
  const Page = lazyPage(load);
  expect(load).not.toHaveBeenCalled();
  render(<Suspense fallback="Загрузка"><Page title="Задания" /></Suspense>);
  expect(screen.getByText("Загрузка")).toBeTruthy();
  expect(await screen.findByRole("heading", { name: "Задания" })).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

it("при ошибке загрузки раздела оставляет навигацию и предлагает перезагрузить страницу", async () => {
  const Page = lazyPage(async () => { throw new Error("module unavailable"); });
  render(<><nav>Меню</nav><Suspense fallback="Загрузка"><Page /></Suspense></>);
  expect(await screen.findByRole("button", { name: "Обновить страницу" })).toBeTruthy();
  expect(screen.getByRole("navigation")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).not.toContain("module unavailable");
});
