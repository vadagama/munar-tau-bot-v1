import type { TemplateDef } from "./types.ts";
const question={name:"question",description:"Вопрос опроса",example:"Когда проводить встречу?"};
const variables=[question,{name:"reason",description:"Причина отмены",example:"Вопрос уточняется"}];
const buttons=[{id:"open",ru:"Открыть опрос",kk:"Сауалнаманы ашу"}];
const deadline={name:"deadline",description:"Окончание в Алматы",example:"01.11.2026 15:00"};
export const pollTemplates:readonly TemplateDef[]=[{
  key:"notices.polls.opened",section:"notices",title:"Новый опрос",scenario:"Информационные опросы",
  description:"Жителям с действующей связью в аудитории. Кнопки берутся из вариантов опроса.",
  variables:[question,deadline],
  ru:"<b>Новый опрос</b>\n\n{question}\n\nВыберите вариант ответа.\nДо {deadline} (Алматы).",
  kk:"<b>Жаңа сауалнама</b>\n\n{question}\n\nЖауап нұсқасын таңдаңыз.\n{deadline} дейін (Алматы).",
},{
  key:"notices.polls.reminder",section:"notices",title:"Напоминание об опросе",scenario:"Информационные опросы",
  description:"Жителям в аудитории, которые ещё не отвечали. Кнопки берутся из вариантов опроса.",
  variables:[question,deadline],
  ru:"<b>Напоминание об опросе</b>\n\n{question}\n\nВыберите вариант ответа.\nДо {deadline} (Алматы).",
  kk:"<b>Сауалнама туралы еске салу</b>\n\n{question}\n\nЖауап нұсқасын таңдаңыз.\n{deadline} дейін (Алматы).",
},{
  key:"notices.polls.canceled",section:"notices",title:"Опрос отменён",scenario:"Информационные опросы",description:"Участнику ранее данного ответа; индивидуальный выбор не раскрывается.",variables,buttons,
  ru:"Опрос «{question}» отменён.\nПричина: {reason}\nРезультаты отменённого опроса не публикуются.",
  kk:"«{question}» сауалнамасы тоқтатылды.\nСебебі: {reason}\nТоқтатылған сауалнаманың нәтижелері жарияланбайды.",
},{
  key:"notices.polls.closed",section:"notices",title:"Опрос завершён",scenario:"Информационные опросы",description:"Участнику окончательного снимка; сводка доступна в карточке.",variables,buttons,
  ru:"Информационный опрос «{question}» завершён. Сводные результаты доступны в карточке.",
  kk:"«{question}» ақпараттық сауалнамасы аяқталды. Жиынтық нәтижелер карточкада қолжетімді.",
}];

const dialogButtons = [
  { id: "open", ru: "{question}", kk: "{question}", variables: [{ name: "question", description: "Вопрос", example: "Когда встречаемся?" }] },
  { id: "option", ru: "{label}", kk: "{label}", variables: [{ name: "label", description: "Вариант", example: "Суббота" }] },
  { id: "long_option", ru: "{number}. {label}", kk: "{number}. {label}", variables: [{ name: "number", description: "Номер варианта", example: "1" }, { name: "label", description: "Начало варианта", example: "Суббота" }] },
  { id: "confirm", ru: "Подтвердить ответ", kk: "Жауапты растау" },
  { id: "change_answer", ru: "Изменить ответ", kk: "Жауапты өзгерту" },
  { id: "back", ru: "К вариантам", kk: "Нұсқаларға" },
  { id: "list", ru: "Все опросы", kk: "Барлық сауалнамалар" },
  { id: "refresh", ru: "Обновить опрос", kk: "Сауалнаманы жаңарту" },
  { id: "prev", ru: "Назад", kk: "Артқа" },
  { id: "next", ru: "Дальше", kk: "Әрі қарай" },
];
const dialogVariables = [
  ...variables,
  deadline,
  { name: "status", description: "Состояние", example: "Открыт" },
  { name: "choice", description: "Только собственный выбор", example: "Суббота" },
  { name: "count", description: "Количество участников", example: "2" },
  { name: "items", description: "Серверное распределение без людей", example: "Суббота: 2" },
];
const dialogs: [string, string, string][] = [
  ["controls", "Действия опроса", "Сауалнама әрекеттері"],
  ["list", "Информационные опросы.", "Ақпараттық сауалнамалар."],
  ["empty", "Доступных информационных опросов пока нет.", "Қолжетімді ақпараттық сауалнамалар әзірге жоқ."],
  ["card", "{question}\nСостояние: {status}\nОкончание (Алматы): {deadline}", "{question}\nКүйі: {status}\nАяқталуы (Алматы): {deadline}"],
  ["own", "Ваш ответ: {choice}. До окончания его можно изменить.", "Жауабыңыз: {choice}. Аяқталғанға дейін оны өзгертуге болады."],
  ["answer_saved", "Ваш ответ: {choice}.\nДо окончания опроса ответ можно будет изменить.\nСпасибо за участие в опросе!", "Жауабыңыз: {choice}.\nСауалнама аяқталғанға дейін жауабыңызды өзгерте аласыз.\nСауалнамаға қатысқаныңызға рақмет!"],
  ["preview", "Выбранный вариант:\n{choice}\nПодтвердите ответ, чтобы сохранить его.", "Таңдалған нұсқа:\n{choice}\nСақтау үшін жауапты растаңыз."],
  ["own_final", "Ваш ответ: {choice}.", "Жауабыңыз: {choice}."],
  ["excluded", "Прежний ответ исключён после потери права участия. Восстановление связи не возвращает его автоматически.", "Қатысу құқығы жоғалғаннан кейін бұрынғы жауап есептен шығарылды. Байланыстың қалпына келуі оны автоматты түрде қайтармайды."],
  ["canceled", "Опрос отменён. Причина: {reason}\nРезультаты недоступны.", "Сауалнама тоқтатылды. Себебі: {reason}\nНәтижелер қолжетімсіз."],
  ["pending_result", "Приём ответов завершён. Итоги формируются автоматически.", "Жауаптарды қабылдау аяқталды. Қорытындылар автоматты түрде жасалады."],
  ["no_access", "Сейчас у вас нет действующей связи в аудитории опроса.", "Қазір сауалнама аудиториясында жарамды байланысыңыз жоқ."],
  ["result", "Ответили: {count}\n{items}\nПоказано только распределение, без имён и индивидуальных ответов.", "Жауап бергендер: {count}\n{items}\nТек жауаптардың бөлінісі көрсетіледі, есімдер мен жеке жауаптар жарияланбайды."],
  ["buttons_only", "Для участия используйте кнопки опроса.", "Қатысу үшін сауалнама батырмаларын пайдаланыңыз."],
  ["state.draft", "Черновик", "Жоба"], ["state.open", "Открыт", "Ашық"],
  ["state.closed", "Завершён", "Аяқталды"], ["state.canceled", "Отменён", "Тоқтатылды"],
];
export const pollDialogTemplates: readonly TemplateDef[] = dialogs.map(([key, ru, kk]) => ({
  key: `polls.${key}`, section: "common", title: `Опросы: ${key}`, scenario: "Информационные опросы",
  description: "Личная карточка и кнопочное участие; чужие ответы не раскрываются.",
  ru, kk, variables: dialogVariables, ...(key === "controls" ? { buttons: dialogButtons } : {}),
}));
