import { expect, it, vi } from "vitest";
import type { DbExecutor } from "../../db/client.ts";
import { B1, makeTestActor } from "../../testing/actors.ts";
import { listPublicAlertUpdates } from "./public-updates.ts";
import { getIncidentUpdates } from "./service.ts";
import { getOutageUpdates } from "../publications/service.ts";
import type { RegistryDeps } from "../registry/service.ts";

const incident = "10000000-0000-4000-8000-000000000001";
const cursor = "10000000-0000-4000-8000-000000000002";
const now = "2026-12-16T11:18:00Z";
const resident = { ...makeTestActor("executor", [B1]), assignments: [] };

it("projects only public fields and keeps the scoped cursor stable", async () => {
  const calls: { sql: string; args?: readonly unknown[] }[] = [];
  const rows = [
    { id: cursor, created_at: now, text: { template: "notices.incidents.partial_recovery",
      vars: { row_title: "Вода", row_public_text: "<b>Публичный текст</b>", areas: "Первый подъезд", internal_reason: "СКРЫТО" } } },
    { id: "legacy", created_at: now, text: { ru: "Работы: &lt;2&gt; &amp; &amp;lt;", kk: "Жұмыстар" } },
    { id: "unrelated", created_at: now, text: { template: "notices.financial.published", vars: { row_title: "СКРЫТО" } } },
    ...Array.from({ length: 18 }, (_, index) => ({ id: `previous-${index}`, created_at: now, text: { ru: "Работы" } })),
  ];
  const db: DbExecutor = { async query<T>(sql: string, args?: readonly unknown[]): Promise<T[]> {
    calls.push({ sql, args });
    return rows as T[];
  } };
  const result = await listPublicAlertUpdates(db, resident, { kind: "incident", id: incident }, cursor);
  expect(result.items[0]).toMatchObject({ id: cursor, kind: "partial_recovery", summary: "<b>Публичный текст</b>", areas: "Первый подъезд" });
  expect(result.items[1]).toMatchObject({ id: "legacy", kind: "notice", summary: "Работы: <2> & &lt;" });
  expect(JSON.stringify(result)).not.toContain("СКРЫТО");
  expect(result.next_cursor).toBe("previous-16");
  expect(calls[0]?.args).toEqual([incident, "incident", resident.person.isTest, resident.person.id, cursor, 21]);
  expect(calls[0]?.sql).toContain("c.start_date");
  expect(calls[0]?.sql).toContain("c.end_date");
  expect(calls[0]?.sql).toContain("p.is_test=$3");
  expect(calls[0]?.sql).toContain("s->'premises_ids' ? p.id::text");
  expect(calls[0]?.sql).toContain("b.financial_version_id is null");
});

it("rejects an invalid cursor without querying the history", async () => {
  const query = vi.fn(async () => []);
  await expect(listPublicAlertUpdates({ query }, resident, { kind: "outage", id: incident }, "invalid"))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(query).not.toHaveBeenCalled();
});

it("does not query historical broadcasts when the current card is unavailable", async () => {
  const query = vi.fn(async () => []);
  const deps = { db: { query } } as unknown as RegistryDeps;
  await expect(getIncidentUpdates(deps, resident, incident, null)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(getOutageUpdates(deps, resident, incident, null)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(query.mock.calls).toHaveLength(2);
});
