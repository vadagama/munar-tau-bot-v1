import { expect, it } from "vitest";
import { formatBuildingAddress, formatPremisesAddress, sortAddressRows } from "./registry.ts";

it("раскрывает сокращение корпуса и сохраняет номер квартиры", () => {
  expect(formatPremisesAddress("100/12 к.1", "apartment", "01")).toBe("100/12 корпус 1, квартира 01");
  expect(formatBuildingAddress("ул. Мира, 100/12 к. 0")).toBe("ул. Мира, 100/12 корпус 0");
  expect(formatBuildingAddress("100/12 корпус 1")).toBe("100/12 корпус 1");
  expect(formatBuildingAddress("26G1")).toBe("26G1");
});

it("выводит тип помещения на языке интерфейса и сохраняет буквенные номера", () => {
  expect(formatPremisesAddress("100/12 к.1", "parking_slot", "А-2")).toBe("100/12 корпус 1, парковочное место А-2");
  expect(formatPremisesAddress("100/12 к.1", "storage", "3", "kk")).toBe("100/12 корпус 1, қойма 3");
  expect(formatPremisesAddress("100/12 к.1", null, null)).toBe("100/12 корпус 1");
});

it("REG-11: сортирует внутри очередей и домов, оставляя дома без очереди в конце", () => {
  const rows = [
    { phase: null, code: "1", number: "1" },
    { phase: 10, code: "1", number: "1" },
    { phase: 2, code: "100/10", number: "1" },
    { phase: 2, code: "100/2", number: "А-10" },
    { phase: 2, code: "100/2", number: "А-02" },
  ];
  expect(sortAddressRows(rows, "phase", "code", "number")).toEqual([...rows].reverse());
  expect(rows[0]?.phase).toBeNull();
});
