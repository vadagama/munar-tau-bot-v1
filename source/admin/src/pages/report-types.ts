import {
  APPLICATION_REPORT_STATES, applicationStateLabel,
} from "../../../core/src/domains/access-applications/settings-catalog";

export type ReportKind = "requests" | "tasks" | "applications";

export interface ReportRow {
  id: string;
  number: string;
  state: string | null;
  title?: string | null;
  category?: string | null;
  calendar_minutes?: number | null;
  kind?: string;
  variant_name?: string | null;
  assignee_name?: string | null;
  submitted_at?: string | null;
  reaction_due_at?: string | null;
}

export interface ReportView {
  is_test: boolean;
  filter_options: {
    buildings: { id: string; label: string }[];
    assignees: { id: string; name: string }[];
  };
  workload?: { person_id: string; name: string | null; open: number; accepted: number }[];
  items: ReportRow[];
  has_more: boolean;
}

export const reportTitles: Record<ReportKind, string> = {
  requests: "Обращения",
  tasks: "Задания",
  applications: "Заявки",
};

const states = {
  requests: {
    new: "Новое", reviewing: "Рассмотрение", need_clarification: "Уточнение", in_work: "В работе",
    on_hold: "Отложено", awaiting_confirmation: "Подтверждение автора", rework: "Доработка",
    closed: "Закрыто", canceled: "Отменено", rejected: "Отклонено",
  },
  tasks: {
    created: "Создано", awaiting_acceptance: "Ожидает принятия", accepted: "Принято исполнителем",
    in_progress: "Выполняется", suspended: "Приостановлено", on_review: "Проверка",
    rework: "Доработка", accepted_admin: "Принято ОСИ", canceled: "Отменено",
  },
  applications: Object.fromEntries(APPLICATION_REPORT_STATES.map(state => [state, applicationStateLabel(state)])),
} satisfies Record<ReportKind, Record<string, string>>;

export const reportStates: Record<ReportKind, Record<string, string>> = states;
export const reportNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value)
  ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value)
  : "Нет данных";
