import { ApiError } from "./errors/api.ts";

export function invalid(message: string): never {
  throw new ApiError("VALIDATION_FAILED", message);
}

/** Session pooler может вернуть JSONB текстом (см. также audit/repo.ts). */
export function jsonValue<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

export function content(value: unknown, label = "текст"): string {
  if (typeof value !== "string" || !value.trim() || value.length > 10000) {
    invalid(`Заполните ${label} (до 10000 символов)`);
  }
  return value.trim();
}

export function dateInput(value: unknown): string {
  if (
    typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) invalid("Укажите дату и время с часовым поясом");
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(value)) invalid("Укажите часовой пояс");
  return new Date(value).toISOString();
}
