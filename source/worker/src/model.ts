import { TASK_STATE_TEXT } from "../../core/src/locales/tasks";
export type Lang = "ru" | "kk";
export type Kind = "applications" | "tasks" | "requests";
export type FileRef = {
  id: string;
  filename: string;
  status?: string;
  mime?: string;
};
export type RecordItem = {
  id: string;
  number: string;
  state: string;
  title?: string;
  kind?: string;
  variant_name?: string;
  description?: string;
  created_at?: string;
  submitted_at?: string;
  work_place?: string;
  location_text?: string;
  assignee_name?: string;
  due_at?: string;
  reaction_due_at?: string;
};
export type Me = {
  person: { id: string; full_name: string };
  profile: { id: string; language?: Lang };
  assigned_roles: string[];
  effective_roles: string[];
};
export type Notice = {
  id: string;
  created_at: string;
  section: Kind;
  target: string;
  number: string;
};
export type Page = {
  items: RecordItem[];
  has_more?: boolean;
  next_cursor?: string | null;
};
export const endpoints = {
  applications: "/v1/access-applications",
  tasks: "/v1/tasks",
  requests: "/v1/requests",
};
export const manager = (me: Me) =>
  me.effective_roles.some((role) =>
    ["deputy", "administrator", "chairman"].includes(role)
  );
export const finished = new Set([
  "closed",
  "canceled",
  "rejected",
  "accepted_admin",
]);
export const langText = (lang: Lang, ru: string, kk: string) =>
  lang === "kk" ? kk : ru;
export const applicationKinds: Record<string, [string, string]> = {
  gate_opening: ["Открытие шлагбаума", "Шлагбаумды ашу"],
  permanent_vehicle: ["Постоянный проезд", "Тұрақты кіру"],
  entrance_pass: ["Пропуск в подъезд", "Кіреберіске рұқсат"],
  parking_access: ["Доступ на паркинг", "Тұраққа кіру"],
  cleaning: ["Клининг", "Тазалау"],
};
const states: Record<string, [string, string]> = {
  new: ["Новая", "Жаңа"],
  in_work: ["В работе", "Жұмыста"],
  need_clarification: ["Нужно уточнение", "Нақтылау қажет"],
  awaiting_confirmation: ["Ожидает подтверждения", "Растауды күтуде"],
  rework: ["На доработке", "Түзетуге берілді"],
  closed: ["Закрыта", "Жабылды"],
  canceled: ["Отменена", "Күші жойылды"],
  rejected: ["Отказано", "Бас тартылды"],
  reviewing: ["На рассмотрении", "Қаралуда"],
  draft: ["Черновик", "Нобай"],
  submitted: ["Подано", "Жіберілді"],
  on_reviewing: ["На рассмотрении", "Қаралуда"],
  reopened: ["Переоткрыто", "Қайта ашылды"],
  on_hold: ["Приостановлено", "Тоқтатылды"],
};
export function title(item: RecordItem, lang: Lang) {
  return item.variant_name || item.title || item.description ||
    (item.kind ? applicationKinds[item.kind]?.[lang === "kk" ? 1 : 0] : undefined) ||
    item.number;
}
export function stateText(item: RecordItem, kind: Kind, lang: Lang) {
  return (kind === "tasks"
    ? TASK_STATE_TEXT[item.state]?.[lang]
    : states[item.state]?.[lang === "kk" ? 1 : 0]) ?? item.state;
}
export function dateText(date: string, lang: Lang) {
  return new Intl.DateTimeFormat(lang === "kk" ? "kk-KZ" : "ru-KZ", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Almaty",
  }).format(new Date(date));
}
export function readStore<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* Состояние сохраняется в памяти вкладки. */ }
}
