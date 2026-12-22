import { expect, it } from "vitest";
import { residentMiniAppMarkup } from "./mini-app.ts";

const id = "10000000-0000-4000-8000-000000000001";
const name = "MunarResidentBot";
const keyboard = (callback: string) => ({ inline_keyboard: [[{ text: "Открыть", callback_data: callback }]] });

it.each([
  ["request", "/request З-26-00001"],
  ["application", `/gateapplication ${id}`],
  ["incident", `/incident ${id}`],
  ["outage", `/publication ${id}`],
  ["poll", `/poll ${id}`],
] as const)("открывает %s через startapp", (kind, command) => {
  expect(residentMiniAppMarkup(name, keyboard(command), { [kind]: id })).toEqual({
    inline_keyboard: [[{ text: "Открыть", url: `https://t.me/${name}?startapp=${kind}_${id}` }]],
  });
});

it("до включения флага, для старых форм и опросных кнопок сохраняет чатовый переход", () => {
  const card = keyboard("/request З-26-1"), pollChoice = keyboard(`/pv ${id} 0`);
  expect(residentMiniAppMarkup(undefined, card, { request: id })).toBe(card);
  expect(residentMiniAppMarkup("name?x=evil", card, { request: id })).toBe(card);
  expect(residentMiniAppMarkup(name, pollChoice, { poll: id })).toBe(pollChoice);
});

it("обращение с ожидаемым действием открывает экран ответа", () => {
  const markup = keyboard("/request З-26-1");
  expect(residentMiniAppMarkup(name, markup, { request: id, requestAction: true })).toEqual({
    inline_keyboard: [[{ text: "Открыть", url: `https://t.me/${name}?startapp=request-action_${id}` }]],
  });
});

it.each([
  [`/gateapplication ${id}`, { application: id }, "application", "Открыть в приложении"],
  ["/request З-26-1", { request: id, requestAction: true }, "request-action", "Қолданбада ашу"],
] as const)("оставляет одну кнопку приложения вместо %s и дополнительных кнопок", (command, targets, kind, text) => {
  const markup = keyboard(command);
  markup.inline_keyboard.push([{ text: "Меню", callback_data: "/menu" }]);
  expect(residentMiniAppMarkup(name, markup, { ...targets, cardButtonText: text })).toEqual({
    inline_keyboard: [[{ text, url: `https://t.me/${name}?startapp=${kind}_${id}` }]],
  });
  expect(residentMiniAppMarkup(name, markup, { cardButtonText: text })).toBe(markup);
});
