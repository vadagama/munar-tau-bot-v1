import { expect, it } from "vitest";
import type { DbExecutor } from "../../db/client.ts";
import { B1, B2, makeTestActor } from "../../testing/actors.ts";
import { noticeAllowed } from "../notifications/service.ts";
import { broadcastIncident } from "./service.ts";
import type { IncidentRow } from "./access.ts";
const exec: DbExecutor = {
  query: async <T>() =>
    [{
      building_id: B1,
      is_test: false,
      responsible_person_id: "current",
    }] as T[],
};
it("отложенный срочный сигнал не доставляется бывшему дежурному", async () => {
  const previous = makeTestActor("duty", [B1], { personId: "previous" });
  const current = makeTestActor("duty", [B1], { personId: "current" });
  const notice = {
    signalId: "signal",
    type: "incident" as const,
    isTest: false,
  };
  expect(await noticeAllowed(exec, previous, notice)).toBe(false);
  expect(await noticeAllowed(exec, current, notice)).toBe(true);
  expect(
    await noticeAllowed(exec, makeTestActor("administrator", [B2]), notice),
  ).toBe(false);
  expect(
    await noticeAllowed(exec, makeTestActor("administrator", [B1]), notice),
  ).toBe(true);
});
it("резервный маршрут недоставки проверяет действующую роль и область", async () => {
  const actor = makeTestActor("duty", [B1]);
  const notice = {
    type: "incident" as const,
    audience: "staff" as const,
    buildingIds: [B1],
    isTest: false,
  };
  expect(await noticeAllowed(exec, actor, notice)).toBe(true);
  actor.assignments = [];
  expect(await noticeAllowed(exec, actor, notice)).toBe(false);
});
it("архивированная публикация отменяет ещё не отправленное уведомление", async () => {
  const db: DbExecutor = { query: async () => [] };
  expect(
    await noticeAllowed(db, makeTestActor("administrator", [B1]), {
      publicationId: "archived",
    }),
  ).toBe(false);
});

it("частичное восстановление называет только подтверждённую зону при прежнем охвате доставки", async () => {
  const sent: unknown[][] = [];
  const db: DbExecutor = {
    async query<T>(sql: string, params: readonly unknown[] = []) {
      if (sql.startsWith("insert into broadcast")) sent.push([...params]);
      return (sql.includes("from building_with_address") ? [{ id: B1, code: "12" }, { id: B2, code: "14" }] : []) as T[];
    },
  };
  const row = { id: "incident", number: "И-1", version: 4, is_test: false, state: "mitigation", title: "Вода",
    public_text: "Идёт проверка", forecast: "До 18:00", next_update_at: null } as IncidentRow;
  const scope = [
    { id: "one", building_id: B1, premises_ids: [], zone: "Первый подъезд", service: "Вода", recovered_at: null },
    { id: "two", building_id: B2, premises_ids: [], zone: "Второй подъезд", service: "Вода", recovered_at: null },
  ];
  await broadcastIncident(db, row, scope, scope, { scopeIds: ["one"], at: "2026-12-16T11:18:00Z" });
  expect(sent[0]?.[0]).toBe("incident:incident:4");
  expect(JSON.parse(String(sent[0]?.[2]))).toMatchObject({
    template: "notices.incidents.partial_recovery", vars: { areas: "12 · Первый подъезд", restored_at: "16.12.2026 16:18" },
  });
  expect(JSON.parse(String(sent[0]?.[3]))).toEqual(scope);
});
