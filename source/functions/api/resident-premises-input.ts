import { ApiError } from "../../core/src/errors/api.ts";
import {
  normalizePhone,
  type Row,
  text,
} from "../../core/src/domains/registry/validation.ts";
import type { ApiDeps } from "./deps.ts";

export function uuid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new ApiError("VALIDATION_FAILED", "Некорректный идентификатор");
  }
  return value.toLowerCase();
}

export function expectedVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия анкеты");
  }
  return value;
}

export function consent(deps: ApiDeps, body: Row) {
  const terms = deps.residentRegistrationTerms;
  if (!terms) {
    throw new ApiError(
      "INVALID_TRANSITION",
      "Условия обработки данных ещё не опубликованы",
    );
  }
  if (body.consent !== true) {
    throw new ApiError("VALIDATION_FAILED", "Требуется согласие");
  }
  if (terms.version !== body.terms_version) {
    throw new ApiError(
      "CONCURRENT_MODIFICATION",
      "Условия обработки данных обновились",
    );
  }
  return { version: terms.version, acceptedAt: new Date().toISOString() };
}

export function personalFields(body: Row) {
  const fullName = text(body, "full_name");
  if (
    fullName.length > 250 || (body.language !== "ru" && body.language !== "kk")
  ) {
    throw new ApiError("VALIDATION_FAILED");
  }
  return {
    full_name: fullName,
    phone_e164: normalizePhone(body.phone_e164),
    language: body.language,
  };
}
