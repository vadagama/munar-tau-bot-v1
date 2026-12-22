// ADR-029. Общий контракт Worker и API. Значения секретов доступны только на сервере.
export const ASSISTANT_RUNTIME_HEADER = "x-assistant-runtime-secret";

/** Отдельный секрет из 32 случайных байт в hex. Секрет учёта расхода переиспользовать нельзя. */
export function isRuntimeSecret(
  value: string | null | undefined,
  usageSecret?: string,
): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value) && value !== usageSecret;
}
