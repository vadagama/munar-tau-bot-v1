export const BARRIER_KINDS = {
  barrier: "Шлагбаум",
  wicket: "Калитка",
  parking_gate: "Ворота на паркинг",
  entrance_door: "Дверь в подъезд",
} as const;

export type BarrierKind = keyof typeof BARRIER_KINDS;

export function barrierNeedsBuilding(kind: unknown) {
  return kind === "parking_gate" || kind === "entrance_door";
}

export const APPLICATION_KINDS = {
  gate_opening: "Открыть шлагбаум",
  permanent_vehicle: "Постоянный доступ в ЖК",
  parking_access: "Постоянный доступ на паркинг",
  entrance_pass: "Постоянный доступ в подъезд",
  cleaning: "Клининг",
} as const;

export type ApplicationKind = keyof typeof APPLICATION_KINDS;

export const APPLICATION_PROCESSING_RULES = {
  permanent_vehicle: "permanent_vehicle_processing",
  parking_access: "parking_access_processing",
  entrance_pass: "entrance_pass_issue",
  cleaning: "cleaning_processing",
} as const satisfies Record<Exclude<ApplicationKind, "gate_opening">, string>;

const applicationKinds: Record<string, string> = {
  gate_opening: "Открытие шлагбаума",
  permanent_vehicle: "Постоянный проезд",
  entrance_pass: "Пропуск в подъезд",
  parking_access: "Доступ на паркинг",
  cleaning: "Клининг",
};
const applicationStates: Record<string, string> = {
  new: "Новая",
  in_work: "В работе",
  need_clarification: "Нужно уточнение",
  awaiting_confirmation: "Ожидает подтверждения",
  rework: "На доработке",
  closed: "Закрыта",
  canceled: "Отменена",
  rejected: "Отказано",
};
export const APPLICATION_REPORT_STATES = Object.keys(applicationStates);
export const applicationKindLabel = (kind: string) => applicationKinds[kind] ?? kind;
export const applicationStateLabel = (state: string) => state === "draft" ? "Черновик" : applicationStates[state] ?? state;

export type FieldMode = "hidden" | "optional" | "required";

export interface ApplicationVariant {
  id: string;
  name: string;
  kind: ApplicationKind;
  is_test: boolean;
  person_id: string;
  reserve_person_id: string;
  barrier_ids: string[];
  building_ids: string[];
  premises_ids: string[];
  comment_mode: FieldMode;
  track_mode: FieldMode;
  reaction_minutes: number | null;
  advance_minutes: number | null;
}


export interface ApplicationKindSettings {
  kind: ApplicationKind;
  name: string | null;
  reaction_seconds: number | null;
}
