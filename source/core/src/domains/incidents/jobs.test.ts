import { expect, it } from "vitest";
import { MemoryAuditRepo, MemoryDb } from "../../testing/memory.ts";
import { sweepEmergencies } from "./jobs.ts";

it.each([
  { accepted_at: "2026-01-01T00:00:00Z", stage: "primary" },
  { accepted_at: null, stage: "reserve" },
])("EMG: запоздалый таймер primary не переназначает принятый или уже переданный сигнал ($stage, $accepted_at)", async signal => {
  let claimed = false;
  class TimerDb extends MemoryDb {
    override async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("select id,entity_id,stage from timer")) {
        return [{ id: "timer", entity_id: "signal", stage: "emergency:primary" }] as T[];
      }
      if (sql.startsWith("select * from emergency_signal")) return [signal] as T[];
      if (sql.startsWith("update timer set state='fired'")) {
        expect(params[0]).toBe("timer");
        claimed = true;
        return [{ id: "timer" }] as T[];
      }
      if (sql.startsWith("select i.id,i.version")) return [];
      return super.query(sql, params);
    }
  }
  const db = new TimerDb();
  expect(await sweepEmergencies({ db, audit: new MemoryAuditRepo() })).toBe(0);
  expect(claimed).toBe(true);
  expect(db.outbox).toEqual([]);
});

it("EMG-05: напоминание идёт ответственному, эскалация председателю только при срабатывании таймера", async () => {
  let fired = false;
  const now = new Date("2026-01-01T00:00:00Z");
  class OverdueDb extends MemoryDb {
    override async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("select id,entity_id,stage from timer")) return [];
      if (sql.startsWith("select i.id,i.version")) return [{
        id: "incident", version: 3, responsible_person_id: "duty", is_test: true, next_update_at: now.toISOString(),
      }] as T[];
      if (sql.startsWith("select distinct a.person_id")) return [{ person_id: "chairman" }] as T[];
      if (sql.startsWith("select v.id from time_rule")) return [{ id: "rule" }] as T[];
      if (sql.startsWith("select id from timer where entity_id")) return [{ id: "timer" }] as T[];
      if (sql.startsWith("update timer set state='fired'")) {
        expect(params).toEqual(["incident", "incident:update:3", now.toISOString()]);
        if (fired) return [];
        fired = true;
        return [{ id: "timer" }] as T[];
      }
      return super.query(sql, params);
    }
  }
  const db = new OverdueDb(), deps = { db, audit: new MemoryAuditRepo() };
  await sweepEmergencies(deps, now);
  await sweepEmergencies(deps, now);
  const notices = db.outbox.map(row => JSON.parse(String((row as unknown[])[0])));
  expect(notices).toMatchObject([
    { personId: "duty", key: "incident:incident:update:3", incidentId: "incident", bot: "worker", important: true },
    { personId: "chairman", key: "incident:incident:escalated:3:chairman", incidentId: "incident", bot: "worker" },
    { personId: "duty", key: "incident:incident:update:3" },
  ]);
});
