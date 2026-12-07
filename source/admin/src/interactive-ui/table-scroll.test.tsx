import { mockTableScroll } from "../test/table-scroll";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Table } from "./table";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("сохраняет строки, догружает локальную порцию и один раз запрашивает продолжение", () => {
  const intersect = mockTableScroll();
  const more = vi.fn();
  render(<Table columns={[{ dataIndex: "name" }]} rowKey="name" dataSource={["A","B","C"].map(name => ({ name }))}
    batchSize={2} onLoadMore={more} />);
  expect(screen.queryByText("C")).toBeNull();
  intersect();
  expect(screen.getByText("A")).toBeVisible();
  expect(screen.getByText("C")).toBeVisible();
  act(() => { intersect(); intersect(); });
  expect(more).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("navigation")).toBeNull();
});

it("при первой загрузке показывает плейсхолдер, при обновлении сохраняет строки", () => {
  const columns = [{ dataIndex: "name", title: "Название" }];
  const { rerender } = render(<Table columns={columns} rowKey="name" loading />);
  const loading = screen.getByRole("status", { name: "Загрузка таблицы" });
  expect(loading).toBeVisible();
  expect(loading).not.toHaveTextContent(/Загрузка/);
  expect(screen.getByRole("columnheader", { name: "Название" })).toBeVisible();

  rerender(<Table columns={columns} rowKey="name" dataSource={[{ name: "Запись" }]} loading />);
  expect(screen.getByRole("status", { name: "Обновление таблицы" })).toBeVisible();
  expect(screen.getByText("Запись")).toBeVisible();

  rerender(<Table columns={columns} rowKey="name" dataSource={[{ name: "Запись" }]} />);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
