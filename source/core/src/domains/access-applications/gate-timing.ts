import { gateResponseParams } from "../timing/contracts.ts";

export function gateResponseDeadline(registeredAt: Date, expectedArrival: Date | null, rule: unknown) {
  const { durationMs, advanceMinutes } = gateResponseParams(rule);
  const startAt = expectedArrival
    ? new Date(Math.max(expectedArrival.getTime() - (advanceMinutes ?? 0) * 60_000, registeredAt.getTime()))
    : registeredAt;
  return { startAt, dueAt: new Date(startAt.getTime() + durationMs) };
}
