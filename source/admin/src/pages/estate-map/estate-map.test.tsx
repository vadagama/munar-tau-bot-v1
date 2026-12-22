import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { EstateMapPage } from "./estate-map";
import { RegistryPage } from "../registry";
import { mapBuildings, resolveMapBuilding } from "./buildings";

vi.mock("../../lib/identity", () => ({ useCabinetIdentity: () => ({ roles: ["chairman"] }) }));
vi.mock("@munar/client/api", () => ({
  apiFetch: async (path: string) => path.endsWith("/barriers")
    ? { barriers: [{ kind: "barrier", name: "Въезд", latitude: 43.191046, longitude: 76.853246 }] }
    : ({ items: path.endsWith("premises")
    ? ["parking_slot", "commercial", "storage"].map(kind => ({ building_id: "a", kind, number: "1" }))
    : path.endsWith("buildings")
    ? [{ id: "a", code: "23F" }, { id: "b", name: "100/7", code: "Б-2" }]
    : path.endsWith("connections") ? [
      { id: "c1", building_id: "a", kind: "apartment", number: "101", full_name: "Иван Петров", status: "active" },
      { id: "c2", building_id: "b", kind: "apartment", number: "202", full_name: "Анна Соколова", status: "active" },
    ] : [] }),
}));
afterEach(cleanup);

it("открывает привязки выбранного корпуса и восстанавливает выделение", async () => {
  render(<MemoryRouter initialEntries={["/registry/map"]}><Routes>
    <Route path="/registry/map" element={<EstateMapPage/>}/>
    <Route path="/registry/connections" element={<RegistryPage section="connections"/>}/>
  </Routes></MemoryRouter>);
  const map = () => within(screen.getByRole("group", { name: "Интерактивные контуры корпусов" }));
  const first = "100/7 к.1 · 23F";
  const list = within(screen.getByRole("navigation", { name: "Список корпусов" }));
  expect(list.getAllByRole("button")).toHaveLength(mapBuildings.length);
  expect(list.getAllByRole("heading").at(-1)).toHaveTextContent("По техническому названию");
  fireEvent.click(list.getByRole("button", { name: "21C" }));
  expect(map().getByLabelText("21C")).toHaveAttribute("aria-current", "true");
  fireEvent.click(list.getByRole("button", { name: /100\/4 к.0.*4G2/ }));
  expect(map().getByLabelText("100/4 к.0 · 4G2")).toHaveAttribute("aria-current", "true");
  fireEvent.click(list.getByRole("button", { name: /100\/7 к.1.*23F/ }));
  expect(map().getByLabelText("100/4 к.0 · 4G2")).not.toHaveAttribute("aria-current");
  fireEvent.click(map().getByLabelText(first));
  expect(await screen.findByText("Иван Петров", {selector:"td"})).toBeVisible();
  expect(screen.queryByText("Анна Соколова", {selector:"td"})).toBeNull();
  fireEvent.click(screen.getByRole("link", {name:/На карту/}));
  expect(map().getByLabelText(first)).toHaveAttribute("aria-current","true");
  fireEvent.click(map().getByLabelText("100/7 к.0 · 24F1"));
  expect(await screen.findByText("Анна Соколова", {selector:"td"})).toBeVisible();
  expect(screen.queryByText("Иван Петров", {selector:"td"})).toBeNull();
  fireEvent.click(screen.getByRole("link", {name:/На карту/}));
  fireEvent.click(map().getByLabelText("21C"));
  expect(await screen.findByText(/нет однозначного соответствия/)).toBeVisible();
  expect(screen.queryByText("Иван Петров", {selector:"td"})).toBeNull();
  expect(screen.queryByText("Анна Соколова", {selector:"td"})).toBeNull();
});

it("разбирает обозначение из XLSX и отклоняет неоднозначное соответствие", () => {
  const corpus = mapBuildings.find(b => b.code === "23F");
  const buildings = [{ id: "1", name: "100/7-1КОРПУС" }];
  expect(resolveMapBuilding(corpus, buildings)).toBe("1");
  expect(resolveMapBuilding(corpus, [...buildings, { id:"2", code:"23F" }])).toBeUndefined();
});

it("каждый переключатель скрывает и возвращает только свой слой", async () => {
  render(<MemoryRouter><EstateMapPage /></MemoryRouter>);
  const map = within(screen.getByRole("group", { name: "Интерактивные контуры корпусов" }));
  const findBuilding = () => map.queryByRole("link", { name: "100/7 к.1 · 23F" });
  const barrier = await map.findByRole("img", { name: "Шлагбаумы: Въезд" });
  fireEvent.click(screen.getByRole("switch", { name: "Здания" }));
  expect(findBuilding()).toBeNull();
  expect(barrier).toBeVisible();
  fireEvent.click(screen.getByRole("switch", { name: "Здания" }));
  for (const label of ["Шлагбаумы", "Подземные парковки", "Кладовки", "Коммерческие помещения"]) {
    const toggle = screen.getByRole("switch", { name: label });
    const marker = () => map.queryByRole("img", { name: new RegExp("^" + label + ":") });
    expect(toggle).toBeChecked();
    expect(marker()).toBeVisible();
    fireEvent.click(toggle);
    expect(marker()).toBeNull();
    expect(findBuilding()).toBeVisible();
    fireEvent.click(toggle);
    expect(marker()).toBeVisible();
  }
});
