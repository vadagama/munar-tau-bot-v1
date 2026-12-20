import { expect, test } from "vitest";
import { workerMiniAppMarkup } from "./worker-mini-app.ts";

const origin = "https://osi-worker.pages.dev";
const id = "10000000-0000-4000-8000-000000000001";
const markup = { inline_keyboard: [[{ text: "Задание", callback_data: "/task ЗД-10" }]] };

test("сохраняет команды бота и открывает задание в кабинете сотрудника", () => {
  expect(workerMiniAppMarkup(origin, markup, { task: id, request: id }, "ru")).toEqual({
    inline_keyboard: [...markup.inline_keyboard, [{
      text: "Открыть в приложении",
      web_app: { url: origin + "/?target=task_" + id },
    }]],
  });
});

test("добавляет ссылку только для рабочего адреса и идентификатора записи", () => {
  expect(workerMiniAppMarkup(undefined, markup, { task: id }, "ru")).toBe(markup);
  expect(workerMiniAppMarkup("https://osi-resident.pages.dev", markup, { task: id }, "ru")).toBe(markup);
  expect(workerMiniAppMarkup(origin, markup, { request: "ОБ-42" }, "kk")).toBe(markup);
});
