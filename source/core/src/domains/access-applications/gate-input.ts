import { invalid, text, type Row } from "../registry/validation.ts";

export interface GateApplicationInput {
  premises_id: string | null;
  barrier_id: string;
  plate_number: string;
  arrival_mode: "on_arrival" | "scheduled";
  expected_arrival_at: string | null;
  track_url: string | null;
}

export function parseGateId(id: unknown, message: string): string {
  if (typeof id !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
    invalid(message);
  }
  return id.toLowerCase();
}

export function parseGateDateTime(value: unknown, message: string): string {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    invalid(message);
  }
  const day = value.slice(0, 10);
  const calendar = new Date(`${day}T00:00:00Z`);
  const arrival = new Date(value);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== day ||
      !Number.isFinite(arrival.getTime())) {
    invalid(message);
  }
  return arrival.toISOString();
}

function trackUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const message = "Укажите корректную ссылку на трек";
  if (typeof value !== "string") invalid(message);
  const link = value.trim();
  if (!link) return null;
  if (!/^https?:\/\//i.test(link) || /[\s\\]/.test(link)) invalid(message);
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    invalid(message);
  }
  if (url.username || url.password) invalid(message);
  return link;
}

export function parseGateApplicationInput(input: Row): GateApplicationInput {
  const premisesId = input.premises_id == null ? null : parseGateId(input.premises_id, "Выберите помещение");
  const barrierId = parseGateId(input.barrier_id, "Выберите шлагбаум");
  const plateNumber = text(input, "plate_number");
  const mode = input.arrival_mode;
  if (mode !== "on_arrival" && mode !== "scheduled") {
    invalid("Укажите, приехали вы уже или подаёте заявку заранее");
  }
  if (mode === "on_arrival" && input.expected_arrival_at != null) {
    invalid("Время приезда указывается для предварительной заявки");
  }
  return {
    premises_id: premisesId,
    barrier_id: barrierId,
    plate_number: plateNumber,
    arrival_mode: mode,
    expected_arrival_at: mode === "scheduled"
      ? parseGateDateTime(input.expected_arrival_at, "Укажите дату и время приезда с часовым поясом")
      : null,
    track_url: trackUrl(input.track_url),
  };
}
