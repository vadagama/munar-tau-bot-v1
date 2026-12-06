import type { TemplateDef, TemplateVar } from "./types.ts";

const headerVariables: TemplateVar[] = [
  { name: "number", description: "Номер обращения", example: "3-26-00028" },
  {
    name: "description",
    description: "Исходный текст обращения",
    example: "Не работает освещение",
  },
];
const statusVariables: TemplateVar[] = [
  {
    name: "status_ru",
    description: "Статус на русском",
    example: "На рассмотрении",
  },
  {
    name: "status_kk",
    description: "Статус на казахском",
    example: "Қарастырылуда",
  },
];
const messageVariable: TemplateVar = {
  name: "message_text",
  description: "Текст сообщения",
  example: "В каком подъезде?",
};
const deadlineVariable: TemplateVar = {
  name: "deadline",
  description: "Срок первого ответа по Алматы",
  example: "07.12.2026 09:00",
};

function requestTemplate(
  name: string,
  title: string,
  ru: string,
  kk: string,
  variables: TemplateVar[] = [],
  audience = "участникам обращения",
): TemplateDef {
  const allVariables = [...headerVariables, ...variables];
  const example = Object.fromEntries(
    allVariables.map(({ name, example }) => [name, example]),
  );
  const translated: Record<string, string> = {
    ...example,
    description: "Жарық жұмыс істемейді",
  };
  if (translated.message_text) translated.message_text = "Қай кіреберісте?";
  return {
    key: `notices.request.${name}`,
    section: "notices",
    scenario: "Уведомления · Обращения",
    title: `${title} → ${audience}`,
    description: `${title} с номером и исходным текстом обращения`,
    variables: allVariables,
    ru: `{number}: {description}\n${ru}`,
    kk: `{number}: {description}\n${kk}`,
    buttons: [{ id: "request", ru: "Открыть обращение", kk: "Өтінішті ашу" }],
    examples: [{
      id: "default",
      title: "Пример доставки",
      ru: example,
      kk: translated,
      buttons: [[{ id: "request" }]],
    }],
  };
}

export const requestNoticeTemplates: readonly TemplateDef[] = [
  requestTemplate(
    "status",
    "Статус обращения",
    "Статус: {status_ru}",
    "Күйі: {status_kk}",
    statusVariables,
  ),
  requestTemplate(
    "registered",
    "Новое обращение со сроком первого ответа",
    "Статус: Новое обращение\nПервый ответ до {deadline}.",
    "Күйі: Жаңа өтініш\nАлғашқы жауап беру мерзімі: {deadline}.",
    [deadlineVariable],
    "автору",
  ),
  requestTemplate(
    "message",
    "Сообщение по обращению",
    "Сообщение: {message_text}",
    "Хабарлама: {message_text}",
    [messageVariable],
  ),
  requestTemplate(
    "attachment",
    "Вложение по обращению",
    "Сообщение: Добавлены вложения",
    "Хабарлама: Тіркемелер қосылды",
  ),
  requestTemplate(
    "status_message",
    "Статус обращения с сообщением",
    "Статус: {status_ru}\nСообщение: {message_text}",
    "Күйі: {status_kk}\nХабарлама: {message_text}",
    [...statusVariables, messageVariable],
  ),
];
