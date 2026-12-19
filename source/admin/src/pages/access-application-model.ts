export const accessApplicationsPath = "/access-applications";
export const accessApplicationsApi = "/v1/access-applications";

const kinds: Record<string, string> = {
  gate_opening: "Открытие шлагбаума",
  permanent_vehicle: "Постоянный проезд",
  entrance_pass: "Пропуск в подъезд",
  parking_access: "Доступ на паркинг",
  cleaning: "Клининг",
};
const states: Record<string, string> = {
  draft: "Черновик",
  new: "Новая",
  in_work: "В работе",
  need_clarification: "Нужно уточнение",
  awaiting_confirmation: "Ожидает подтверждения",
  rework: "На доработке",
  closed: "Закрыта",
  canceled: "Отменена",
  rejected: "Отказано",
};

export interface Application {
  id: string;
  number: string;
  kind: string;
  state: string;
  variant_name?: string | null;
  submitted_at?: string | null;
  assignee_name?: string | null;
  author_name?: string | null;
  processing_seconds?: number | null;
  reaction_due_at?: string | null;
  processing_due_at?: string | null;
}

export const applicationKind = (row: Application) => row.variant_name ?? kinds[row.kind] ?? row.kind;
export const applicationState = (state: string) => states[state] ?? state;

export function applicationAssignee(row: Application) {
  return row.assignee_name === null ? "Не назначен" : row.assignee_name;
}

const archiveStates = ["closed", "canceled", "rejected"];

export function applicationStatusOptions(archive: boolean) {
  return Object.entries(states)
    .filter(([state]) => state !== "draft" && archiveStates.includes(state) === archive)
    .map(([value, label]) => ({ value, label }));
}

export function applicationProcessingTime(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return seconds < 1 ? "< 1 сек" : `${Math.floor(seconds)} сек`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return [
    days ? `${days} д` : null,
    hours ? `${hours} ч` : null,
    minutes % 60 ? `${minutes % 60} мин` : null,
  ].filter(Boolean).join(" ");
}
