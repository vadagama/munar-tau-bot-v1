import { expect, it } from "vitest";
import { taskInstruction, taskLocation } from "./instruction.ts";

it("убирает повтор адреса из старого задания и сохраняет описание", () => {
  const address = "100/7 корпус 0, квартира 4";
  const description = "Проверить радиатор\n\nПовторно посетить квартиру";
  const instruction = address + ", 100/7 корпус 0 квартира 4\n\n" + description;
  const task = { request_id: "r", title: "Обращение З-26-00036", instruction };
  expect(taskInstruction(task)).toEqual({ object: address, description });
  expect(taskInstruction({ ...task, template_id: "t" })).toEqual({ description: instruction });
  const location = taskLocation(address, "вход со двора");
  expect(location).toBe(address + ", вход со двора");
  expect(taskInstruction({ ...task, instruction: location + "\n\n" + description }).object).toBe(location);
});
