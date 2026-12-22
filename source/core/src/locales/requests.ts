import type { Loc } from "./registry.ts";

const labels: Record<string, Loc> = {
  draft: { ru: "Черновик", kk: "Жоба" },
  new: { ru: "Новая", kk: "Жаңа" },
  reviewing: { ru: "На рассмотрении", kk: "Қарастырылуда" },
  need_clarification: { ru: "Нужно уточнение", kk: "Нақтылау қажет" },
  in_work: { ru: "В работе", kk: "Орындалуда" },
  on_hold: { ru: "Отложена", kk: "Кейінге қалдырылды" },
  awaiting_confirmation: { ru: "Ожидает подтверждения", kk: "Растауды күтуде" },
  rework: { ru: "На доработке", kk: "Түзетуде" },
  closed: { ru: "Закрыта", kk: "Жабылды" },
  canceled: { ru: "Отменена", kk: "Тоқтатылды" },
  rejected: { ru: "Отказано", kk: "Қабылданбады" },
};
/** Подпись состояния обращения: одна — по языку получателя. */
export function requestStateText(state: unknown, lang: "ru" | "kk"): string {
  const value = labels[String(state)];
  if (!value) return lang === "kk" ? "Белгісіз күй" : "Неизвестный статус";
  return value[lang];
}

const noticeLabels: Record<string, Loc> = {
  new: { ru: "Новое обращение", kk: "Жаңа өтініш" },
  closed: { ru: "Обращение закрыто", kk: "Өтініш жабылды" },
  need_clarification: { ru: "Требуется уточнение информации", kk: "Ақпаратты нақтылау қажет" },
  on_hold: { ru: "Обращение отложено", kk: "Кейінге қалдырылды" },
  canceled: { ru: "Обращение отменено", kk: "Тоқтатылды" },
};

/** Полная подпись состояния в уведомлении. */
export function requestStateLoc(state: unknown): Loc {
  return noticeLabels[String(state)] ?? labels[String(state)] ??
    { ru: "Неизвестный статус", kk: "Белгісіз күй" };
}
