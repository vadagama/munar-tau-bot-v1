export const statuses = {
  awaiting: "Ожидает принятия",
  accepted: "Принято",
  working: "Выполняется",
  rework: "На доработке",
  suspended: "Приостановлено",
  review: "На проверке",
  done: "Принято администратором",
  declined: "Назначение отклонено",
  canceled: "Отменено",
} as const;

export type Status = keyof typeof statuses;
export type Queue = "active" | "review" | "archive";
export type Event = { title: string; at: string; text?: string };
export type Notice = { id?: string; taskId: string; title: string; at: string; read?: boolean };
export type Visit = { id?: string; version?: number; day: string; start: string; end: string; state: "proposed" | "confirmed" | "no-access"; note?: string };
export type Attachment = { id: string; file: File };
export type Report = { result: string; finished: string; files: Attachment[]; savedFiles?: MediaItem[]; volume?: string; checks?: boolean[]; missing?: string };
export type Task = {
  id: string; number?: string; title: string; address: string; category?: string;
  day: string; time: string; urgent?: boolean; status: Status; instruction: string; checklist?: string[];
  version?: number; request?: RequestDetails; canExecute?: boolean; canAsk?: boolean;
  requiredEvidence?: { id: string; kind?: "photo" | "file"; required: boolean }[];
  photoRequired?: boolean; visitRequired?: boolean; visit?: Visit; remarks?: string; blocker?: string;
  pauseRequested?: boolean; returnState?: "accepted" | "working" | "rework"; draft?: Report; reports: Report[]; history: Event[];
};
export type Workspace = { tasks: Task[]; notices: Notice[] };

export const reportEvents = {
  sent: "Отчёт отправлен на проверку",
  approved: "Отчёт принят администратором",
  returned: "Администратор вернул отчёт на доработку",
} as const;

const zone = "Asia/Almaty";
export function localStamp(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" })
    .format(date).replace(" ", "T");
}
export const demoDay = (offset = 0) => localStamp(new Date(Date.now() + offset * 86_400_000)).slice(0, 10);
export const dateLabel = (day: string, format: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) =>
  new Intl.DateTimeFormat("ru-KZ", { timeZone: zone, ...format }).format(new Date(day + "T12:00:00+05:00"));

export function deadline(task: Task) {
  if (!task.day) return "Без срока";
  const day = task.day === demoDay() ? "Сегодня" : task.day === demoDay(1) ? "Завтра" : dateLabel(task.day);
  return day + ", до " + task.time;
}
export function queue(status: Status): Queue {
  if (status === "review") return "review";
  if (status === "done" || status === "declined" || status === "canceled") return "archive";
  return "active";
}
export const taskNumber = (task: Task) => task.number ?? `ЗД-${task.id}`;
export function newReport(draft?: Report): Report {
  if (!draft) return { result: "", finished: localStamp(), files: [] };
  return {
    result: [draft.volume, draft.result, draft.missing].map(value => value?.trim()).filter(Boolean).join("\n\n"),
    finished: draft.finished,
    files: draft.files,
  };
}

function seedTask(fields: Omit<Task, "history" | "reports">): Task {
  return { ...fields, reports: [], history: [{ title: "Назначено администратором", at: demoDay(-1) + "T16:40" }] };
}

export function seed(): Workspace {
  const today = demoDay();
  const review = seedTask({
    id: "0243", title: "Очистить ливневую решётку", address: "Дом 8 · въезд во двор", category: "Территория",
    day: demoDay(-1), time: "17:30", status: "review", instruction: "Убрать листву из лотка и проверить сток.",
  });
  review.reports.push({ ...newReport(), finished: review.day + "T15:45", volume: "Очищены решётка и 2 м лотка.", result: "Вода уходит свободно." });
  const done = seedTask({
    id: "0239", title: "Закрепить поручень у входа", address: "Дом 3 · подъезд 1", category: "Территория",
    day: demoDay(-3), time: "16:00", status: "done", instruction: "Проверить крепления на всей длине поручня.",
  });
  done.history.unshift({ title: reportEvents.approved, at: demoDay(-2) + "T10:20" });
  done.reports.push({ ...newReport(), finished: done.day + "T14:20", volume: "Заменены 2 крепления.", result: "Поручень закреплён." });
  return { tasks: [
    seedTask({
      id: "0248", title: "Устранить течь в подвале", address: "Дом 12 · подвал, секция Б",
      category: "Сантехника", day: today, time: "14:00", urgent: true, status: "awaiting",
      instruction: "Проверить соединение на линии холодной воды у вводного узла. После ремонта проверить, что соединение сухое.",
      photoRequired: true,
    }),
    seedTask({
      id: "0246", title: "Заменить светильник в подъезде", address: "Дом 7 · подъезд 2, этаж 1",
      category: "Электрика", day: today, time: "17:00", status: "working",
      instruction: "Заменить светильник над лестничной площадкой первого этажа.",
      photoRequired: true,
    }),
    seedTask({
      id: "0245", title: "Проверить напор воды", address: "Дом 19 · квартира 12",
      category: "Сантехника", day: demoDay(1), time: "15:00", status: "accepted", visitRequired: true,
      visit: { day: demoDay(1), start: "10:00", end: "11:00", state: "confirmed" },
      instruction: "Проверить напор холодной воды на кухне и записать результат замера.",
    }),
    seedTask({
      id: "0242", title: "Отрегулировать доводчик двери", address: "Дом 4 · подъезд 3",
      category: "Территория", day: demoDay(1), time: "18:00", status: "rework",
      remarks: "Дверь не защёлкивается при закрытии с небольшого угла. Проверьте ход двери и приложите фото результата.",
      instruction: "Дверь должна закрываться плавно и защёлкиваться без усилия.",
      photoRequired: true,
    }), review, done,
  ], notices: [
    { taskId: "0248", title: "Вам назначено срочное задание", at: today + "T09:10" },
    { taskId: "0242", title: "Администратор вернул задание на доработку", at: today + "T08:40" },
    { taskId: "0245", title: "Житель согласовал время визита", at: demoDay(-1) + "T17:20", read: true },
  ] };
}

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("munar-worker-prototype", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("workspace");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
export async function loadWorkspace(): Promise<Workspace> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db.transaction("workspace").objectStore("workspace").get("demo");
    request.onsuccess = () => resolve(request.result ?? seed());
    request.onerror = () => reject(request.error);
  });
}
export async function storeWorkspace(value: Workspace): Promise<void> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("workspace", "readwrite");
    transaction.objectStore("workspace").put(value, "demo");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readWorkerLocal<T>(key: string): Promise<T | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db.transaction("workspace").objectStore("workspace").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function writeWorkerLocal<T>(key: string, value: T | undefined): Promise<void> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("workspace", "readwrite");
    const store = transaction.objectStore("workspace");
    if (value === undefined) store.delete(key);
    else store.put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}
import type { RequestDetails } from "./task-request";
import type { MediaItem } from "./media-gallery";
