export type Language = "ru" | "kk";
export type Attachment = { id: string; name: string; file: Blob };
export type Entry = { author: string; text: string; at: string; files?: Attachment[] };
export type Place = { id: string; label: string; kind: string; role: string; state: "active" | "pending" };
export type Grant = { id: string; place: string; name: string; role: string; invite?: boolean };
export type Visit = { date: string; from: string; to: string; state: "proposed" | "confirmed" | "declined" | "suggested" };
export type TicketState = "draft" | "new" | "reviewing" | "in_work" | "clarification" | "on_hold" | "rework" | "result" | "closed" | "canceled" | "rejected";
export type Ticket = {
  id: string; number?: string; kind: string; place: string; text: string; state: TicketState;
  at: string; files: Attachment[]; thread: Entry[]; shared: string[];
  visit?: Visit; report?: string; rating?: number; appeal?: string; cancelRequested?: boolean;
};
export type ApplicationState = "draft" | "new" | "accepted" | "clarification" | "opened" | "closed" | "canceled" | "rejected";
export type Application = {
  id: string; number?: string; at?: string; kind: string; place: string; barrier: string; plate: string;
  name: string; entrance: string; when: string; link?: string; cancelRequested?: boolean; text: string; state: ApplicationState;
  files: Attachment[]; thread: Entry[];
};
export type Profile = { name: string; phone: string; status: "pending" | "active" | "clarification" | "rejected"; correction?: { name: string; phone: string } };
export type Notice = { id: string; title: string; detail: string; path: string; at: string; read?: boolean };
export type Mode = "immediate" | "digest" | "off";
export type Workspace = {
  profile: Profile | null; language: Language; places: Place[]; grants: Grant[]; tickets: Ticket[];
  applications: Application[]; notices: Notice[]; modes: Record<"news" | "reports" | "statuses", Mode>;
  vote?: string[]; supported?: boolean; ideaComments?: string[]; moderationAppeal?: string;
  initiatives: { id: string; title: string; text: string; files: Attachment[]; houses: string[] }[];
};

// A phone can open the demo over HTTP on the local network.
export const newId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");

export const kinds = ["Заявка на работу", "Вопрос", "Жалоба", "Экстренная ситуация"] as const;
export const applicationKinds = ["Открыть шлагбаум", "Постоянный доступ в ЖК", "Постоянный доступ на паркинг", "Постоянный доступ в подъезд"] as const;
export const cleaningKind = "Клининг";
export const roles = ["Собственник", "Член семьи", "Арендатор", "Представитель"] as const;
export const placeKinds = ["Квартира", "Парковочное место", "Кладовка", "Коммерческое помещение"] as const;
export const ticketLabels: Record<TicketState, string> = {
  draft: "Черновик", new: "Новое", reviewing: "На рассмотрении", in_work: "В работе",
  clarification: "Нужно уточнение", on_hold: "Приостановлено", rework: "На доработке",
  result: "Ожидает подтверждения", closed: "Закрыто", canceled: "Отменено", rejected: "Отклонено",
};
export const applicationLabels: Record<ApplicationState, string> = {
  draft: "Черновик", new: "Отправлена", accepted: "Принята охраной", clarification: "Нужно уточнение", opened: "Выполнена",
  closed: "Подтверждена", canceled: "Отменена", rejected: "Отклонена",
};
export const ticketArchive = (ticket: Ticket) => ["closed", "canceled", "rejected"].includes(ticket.state);
export const applicationArchive = (app: Application) => ["closed", "canceled", "rejected"].includes(app.state);
export const dateLabel = (iso: string, lang: Language = "ru") => new Intl.DateTimeFormat(lang === "kk" ? "kk-KZ" : "ru-RU", {
  timeZone: "Asia/Almaty", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
}).format(new Date(iso));
export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Almaty" }).format(new Date());
export const entry = (text: string, author = "Вы", files?: Attachment[]): Entry => ({ text, author, at: new Date().toISOString(), files });
export const makeNotice = (title: string, detail: string, path: string): Notice => ({
  id: newId(), title, detail, path, at: new Date().toISOString(),
});
export const nextNumber = (prefix: string, items: { number?: string }[]) => {
  const year = today().slice(2, 4);
  const last = items.reduce((max, item) => Math.max(max, Number(item.number?.split("-").at(-1)) || 0), 186);
  return `${prefix}-${year}-${String(last + 1).padStart(5, "0")}`;
};
export function seed(): Workspace {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const place = "Дом 19 · квартира 12";
  const ticket = (patch: Partial<Ticket> & Pick<Ticket, "id" | "number" | "text">): Ticket => ({
    kind: kinds[0], place, state: "in_work", at, files: [], thread: [], shared: [], ...patch,
  });
  return {
    profile: { name: "Айдана Садыкова", phone: "+7 700 000 00 12", status: "active" },
    language: "ru", places: [
      { id: "flat", label: place, kind: placeKinds[0], role: roles[0], state: "active" },
      { id: "parking", label: "Паркинг 2 · место 48", kind: placeKinds[1], role: roles[0], state: "active" },
    ],
    grants: [{ id: "family", place: "flat", name: "Данияр Садыков", role: roles[1] }],
    tickets: [
      ticket({ id: "0187", number: "З-26-00187", place: "Дом 7 · подъезд 2", text: "Не горит свет на первом этаже", thread: [entry("Заявка передана электрику. Проверим светильник сегодня.", "Администратор ОСИ")] }),
      ticket({ id: "0182", number: "З-26-00182", text: "Слабый напор холодной воды на кухне", visit: { date: today(), from: "16:00", to: "17:00", state: "proposed" } }),
      ticket({ id: "0179", number: "З-26-00179", text: "Дверь подъезда не закрывается до конца", place: "Дом 4 · подъезд 3", state: "result", report: "Отрегулировали доводчик. Дверь закрывается плавно и защёлкивается." }),
      ticket({ id: "0170", number: "З-26-00170", kind: kinds[1], text: "Когда уберут листья во дворе?", place: "Территория ЖК", state: "closed", report: "Уборка выполнена 10 декабря." }),
    ],
    applications: [{
      id: "gate-1", number: "П-26-00103", at, kind: applicationKinds[0], place, barrier: "Главный въезд", plate: "217 ABC 02",
      name: "", entrance: "", when: "", text: "Доставка мебели", state: "accepted", files: [],
      thread: [entry("Заявку принял дежурный.", "Охрана")],
    }],
    notices: [
      makeNotice("Работы выполнены", "З-26-00179 · Проверьте результат по доводчику", "/request/0179"),
      makeNotice("Предложено время визита", "З-26-00182 · 16:00–17:00", "/request/0182"),
      makeNotice("Уборка двора в выходные", "Объявление ОСИ", "/publication"),
      makeNotice("Освещение двора", "Опрос жителей", "/poll"),
      makeNotice("Отчёт ОСИ за ноябрь", "Финансовая публикация", "/financial"),
      makeNotice("Правила пользования паркингом", "Документ ОСИ", "/document"),
      makeNotice("Озеленение двора", "Инициатива жильцов", "/initiatives"),
      makeNotice("Временное отключение воды", "Сообщение о ходе работ", "/incident"),
      makeNotice("План работ на декабрь", "Опубликованный план ОСИ", "/plans"),
    ],
    modes: { news: "immediate", reports: "immediate", statuses: "immediate" }, initiatives: [],
  };
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("munar-resident-prototype", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("workspace");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}
export async function readWorkspace(): Promise<Workspace> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("workspace").objectStore("workspace").get("demo");
    request.onsuccess = () => resolve(request.result ?? seed());
    request.onerror = () => reject(request.error);
  });
}
export async function saveWorkspace(workspace: Workspace): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("workspace", "readwrite");
    transaction.objectStore("workspace").put(workspace, "demo");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}
