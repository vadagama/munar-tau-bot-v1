import { gateResponseParams } from "../timing/contracts.ts";

export function gateResponseDeadline(registeredAt: Date, expectedArrival: Date | null, shiftStart: Date, rule: unknown) {
  const { durationMs, advanceMinutes } = gateResponseParams(rule);
  const earliest = expectedArrival && advanceMinutes !== null
    ? expectedArrival.getTime() - advanceMinutes * 60_000
    : shiftStart.getTime();
  const startAt = expectedArrival
    ? new Date(Math.max(earliest, shiftStart.getTime(), registeredAt.getTime()))
    : registeredAt;
  return { startAt, dueAt: new Date(startAt.getTime() + durationMs) };
}
