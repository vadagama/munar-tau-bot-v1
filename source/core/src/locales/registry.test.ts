import { expect, it } from "vitest";
import { formatBuildingAddress, formatPremisesAddress } from "./registry.ts";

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
