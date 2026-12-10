import { expect, it } from "vitest";
import { gateResponseDeadline } from "./gate-timing.ts";

const date = (time: string) => new Date(`2026-12-10T${time}:00+05:00`);
const calendar = { hours: 1 / 30, clock: "calendar" };

it.each([
  ["08:15", null, "08:00", calendar, "08:15"],
  ["07:30", "08:40", "08:00", calendar, "08:00"],
  ["07:30", "08:40", "08:00", { ...calendar, advance_minutes: 10 }, "08:30"],
  ["07:30", "08:40", "08:00", { ...calendar, advance_minutes: 60 }, "08:00"],
  ["08:35", "08:40", "08:00", { ...calendar, advance_minutes: 10 }, "08:35"],
] as const)("вычисляет начало отсчёта для подачи в %s", (now, arrival, shift, rule, start) => {
  const result = gateResponseDeadline(date(now), arrival === null ? null : date(arrival), date(shift), rule);
  expect(result.startAt).toEqual(date(start));
  expect(result.dueAt.getTime() - result.startAt.getTime()).toBe(120_000);
});

it("отклоняет режим рабочего времени и некорректное упреждение", () => {
  const times = [date("07:30"), date("08:40"), date("08:00")] as const;
  for (const rule of [{ ...calendar, clock: "working" }, { ...calendar, advance_minutes: -1 }]) {
    expect(() => gateResponseDeadline(...times, rule)).toThrow();
  }
});

it("поддерживает срок реакции короче минуты", () => {
  const result = gateResponseDeadline(date("08:15"), null, date("08:00"), { hours: 0.5 / 60, clock: "calendar" });
  expect(result.dueAt.getTime() - result.startAt.getTime()).toBe(30_000);
});
