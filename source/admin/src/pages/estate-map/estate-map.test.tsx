import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { EstateMapPage } from "./estate-map";
import { RegistryPage } from "../registry";
import { mapBuildings, resolveMapBuilding } from "./buildings";

vi.mock("../../lib/identity", () => ({ useCabinetIdentity: () => ({ roles: ["chairman"] }) }));
vi.mock("../../lib/api", () => ({
  apiFetch: async (path: string) => ({ items: path.endsWith("buildings")
    ? [{ id: "a", code: "23F" }, { id: "b", name: "100/7", code: "Б-2" }]
    : path.endsWith("premises") ? [
      { id: "p1", building_id: "a", kind: "apartment", number: "101" },
      { id: "p2", building_id: "b", kind: "apartment", number: "202" },
    ] : [] }),
}));
afterEach(cleanup);

it("открывает реальные помещения выбранного корпуса и восстанавливает выделение", async () => {
  render(<MemoryRouter initialEntries={["/registry/map"]}><Routes>
    <Route path="/registry/map" element={<EstateMapPage/>}/>
    <Route path="/registry/premises" element={<RegistryPage section="premises"/>}/>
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
  expect(await screen.findByText("101", {selector:"td"})).toBeVisible();
  expect(screen.queryByText("202", {selector:"td"})).toBeNull();
  fireEvent.click(screen.getByRole("link", {name:/На карту/}));
  expect(map().getByLabelText(first)).toHaveAttribute("aria-current","true");
  fireEvent.click(map().getByLabelText("100/7 к.0 · 24F1"));
  expect(await screen.findByText("202", {selector:"td"})).toBeVisible();
  expect(screen.queryByText("101", {selector:"td"})).toBeNull();
  fireEvent.click(screen.getByRole("link", {name:/На карту/}));
  fireEvent.click(map().getByLabelText("21C"));
  expect(await screen.findByText(/нет однозначного соответствия/)).toBeVisible();
  expect(screen.queryByText("101", {selector:"td"})).toBeNull();
  expect(screen.queryByText("202", {selector:"td"})).toBeNull();
});

it("разбирает обозначение из XLSX и отклоняет неоднозначное соответствие", () => {
  const corpus = mapBuildings.find(b => b.code === "23F");
  const buildings = [{ id: "1", name: "100/7-1КОРПУС" }];
  expect(resolveMapBuilding(corpus, buildings)).toBe("1");
  expect(resolveMapBuilding(corpus, [...buildings, { id:"2", code:"23F" }])).toBeUndefined();
});
