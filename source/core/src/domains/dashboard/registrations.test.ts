import { registrationReviewQueues } from "../registrations/queries.ts";
import { getDashboard } from "./service.ts";
import { describe, it, expect, vi } from "vitest";
import type { Actor } from "../../pdp/types.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { dashboardRegistrationsAnalytics } from "./registrations.ts";
const actor = { person: { id: "p", isTest: true, status: "active" }, assignments: [{ role: "administrator", scopeBuildingIds: ["b"] }] } as Actor;
describe("dashboard registrations analytics", () => {
  it("denies aggregates without registration.review before reading data", async () => {
    const query = vi.fn();
    await expect(dashboardRegistrationsAnalytics({ db: { query } } as unknown as RegistryDeps, { ...actor, assignments: [{ role: "executor" }] } as Actor, "month")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(query).not.toHaveBeenCalled();
  });
  it("counts approved decisions with listRegistrations scope", async () => {
    const query = vi.fn().mockResolvedValue([]);
    await dashboardRegistrationsAnalytics({ db: { query } } as unknown as RegistryDeps, actor, "year");
    const [sql, params] = query.mock.calls[0]!;
    expect(params[0]).toBe(true);
    expect(params[1]).toEqual(["b"]);
    expect(sql).toContain("r.superseded_by is null");
    expect(sql).toContain("r.state='approved'");
    expect(sql).toContain("decided_at >= $3::timestamptz");
    expect(sql).toContain("p.building_id=any($2::uuid[])");
    expect(sql).not.toContain("r.full_name");
    expect(JSON.parse(params[4] as string)).toHaveLength(12);
  });
  it("tech_admin reads approved registrations without building scope", async () => {
    const query = vi.fn().mockResolvedValue([]);
    await dashboardRegistrationsAnalytics({ db: { query } } as unknown as RegistryDeps, { ...actor, assignments: [{ role: "tech_admin" }] } as Actor, "week");
    const [, params] = query.mock.calls[0]!;
    expect(params[1]).toBeNull();
  });
  it("returns empty buckets when the database has nothing", async () => {
    const query = vi.fn().mockResolvedValue([]);
    const result = await dashboardRegistrationsAnalytics({ db: { query } } as unknown as RegistryDeps, actor, "week");
    expect(result.buckets).toEqual([]);
  });
});

describe("REG-01/02а: очереди на главной", () => {
  it("отбирает активные анкеты видимых домов до подсчёта, без истории и профиля", async () => {
    const query = vi.fn().mockResolvedValue([]);
    const result = await registrationReviewQueues({ db: { query } } as unknown as RegistryDeps, actor);
    expect(result).toEqual({ primary: { total: 0, items: [] }, bindings: { total: 0, items: [] } });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0]!;
    expect(params).toEqual([["b"], true, ["pending_review", "need_clarification", "disputed"]]);
    expect(sql).toContain("r.premises_id is null or p.building_id=any($1::uuid[])");
    expect(sql).toContain("r.is_test=$2");
    expect(sql).toContain("r.superseded_by is null");
    expect(sql).toContain("r.state=any($3::text[])");
    expect(sql).toContain("count(*) over (partition by");
    expect(sql).toContain("row_number() over (partition by");
    expect(sql).toContain("position_in_queue<=20");
    expect(sql).not.toMatch(/telegram_username|confirmed_draft|select r\.\*/);
  });

  it("сохраняет отдельные полные счётчики и все активные анкеты одного человека", async () => {
    const records = Array.from({ length: 40 }, (_, i) => ({
      id: String(i), person_id: "same", state: "pending_review", full_name: "Житель " + i,
      premises_id: i < 20 ? null : "premises", queue_total: i < 20 ? "32" : "105",
    }));
    const query = vi.fn(async (sql: string, _params: unknown[]) => sql.includes("from registration r") ? records : []);
    const { widgets } = await getDashboard({ db: { query } } as unknown as RegistryDeps,
      { ...actor, assignments: [{ role: "tech_admin" }] } as Actor);
    const [primary, bindings] = widgets;
    expect(query.mock.calls[0]![1][0]).toBeNull();
    expect(primary).toMatchObject({ id: "registrations", total: 32 });
    expect(bindings).toMatchObject({ id: "bindings", total: 105 });
    expect(primary!.items).toHaveLength(20);
    expect(bindings!.items).toHaveLength(20);
    expect(primary!.items[0]).toMatchObject({ label: "Житель 0", href: "/registrations?registration=0" });
    expect(bindings!.items[0]).toMatchObject({ label: "Житель 20", href: "/registrations?registration=20" });
  });

  it("запрещает чтение очередей без registration.review", async () => {
    const query = vi.fn();
    await expect(registrationReviewQueues({ db: { query } } as unknown as RegistryDeps,
      { ...actor, assignments: [{ role: "executor" }] } as Actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(query).not.toHaveBeenCalled();
  });
});
