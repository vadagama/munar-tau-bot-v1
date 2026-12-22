import { afterEach, expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { MemoryAuditRepo } from "../../testing/memory.ts";
import { recipientActor } from "../notifications/recipient.ts";
import { submitGateDraft } from "./gate-submission.ts";
import { gateNoticeAllowed } from "./gate-access.ts";

vi.mock("../notifications/recipient.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("../notifications/recipient.ts")>(),
  recipientActor: vi.fn(),
}));

const author: Actor = {
  person: { id: "author", fullName: "", status: "active", isTest: true },
  profile: { id: "profile", personId: "author", language: "ru", isTest: true },
  assignments: [],
  emulation: null,
};

const variantId = "44444444-4444-4444-8444-444444444444";
function fixture(options: { noAssignment?: boolean; noReserve?: boolean; variant?: { building: string }; commonGate?: boolean } = {}) {
  vi.mocked(recipientActor).mockImplementation(async (_, id) => {
    if (options.noReserve && id === "reserve") return null;
    return {
      ...author,
      person: { ...author.person, id },
      assignments: [{
        id: "duty", role: "duty", scopeBuildingIds: ["building"],
        regulationsRights: false, financialRights: false, registryExportRights: false,
      }],
    };
  });
  let savedKey: { request_hash: unknown; response: unknown } | undefined;
  const query = vi.fn(async (sql: string, args: readonly unknown[] = []) => {
    if (sql.includes("audience_clock()") || sql.includes("pg_advisory_xact_lock")) return [];
    if (sql.includes("from idempotency_key")) return savedKey ? [savedKey] : [];
    if (sql.includes("select premises_id, barrier_id")) return [{
      premises_id: options.commonGate ? null : "premises", barrier_id: "barrier", version: 1, state: "draft",
      expected_arrival_at: "2027-01-01T08:20:00+05:00",
      variant_id: options.variant ? variantId : null, applicant_comment: options.variant ? "Въезд гостя" : null,
    }];
    if (sql.includes("from premises p")) return [{ building_id: "building" }];
    if (sql.startsWith("select clock_timestamp")) return [{ at: "2026-12-31T20:00:00Z" }];
    if (sql.includes("from access_application_variant")) return [{
      id: variantId, name: "Гостевой въезд", person_id: "primary", reserve_person_id: "reserve",
      building_ids: [options.variant?.building], barrier_ids: ["barrier"], premises_ids: [],
      comment_mode: "required", track_mode: "hidden", reaction_minutes: 9, advance_minutes: 10,
    }];
    if (sql.startsWith("select name from access_barrier")) return [{ name: "Калитка" }];
    if (sql.includes("join access_application_assignment")) return options.noAssignment ? [] : [{
      name: "Северный въезд",
      person_id: "primary", reserve_person_id: "reserve",
    }];
    if (sql.includes("from access_application_kind_settings")) return [];
    if (sql.includes("from time_rule_version")) {
      return [{ id: "regulation", params: { clock: "calendar", hours: 1 / 30, advance_minutes: 5 } }];
    }
    if (sql.includes("insert into number_sequence")) return [{ seq: "3" }];
    if (sql.includes("update access_application") || sql.includes("insert into outbox")) return [];
    if (sql.includes("insert into idempotency_key")) {
      savedKey = { request_hash: args[2], response: args[3] };
      return [];
    }
    throw new Error(`Неожиданный запрос: ${sql}`);
  });
  const exec = { query: query as DbClient["query"] };
  const db: DbClient = { ...exec, transaction: cb => cb(exec), close: async () => {} };
  const audit = new MemoryAuditRepo();
  const append = vi.spyOn(audit, "append");
  return { deps: { db, audit }, query, append };
}

afterEach(() => vi.clearAllMocks());

it("регистрирует один номер по календарю Алматы, сохраняет назначение по виду заявки и ставит адресные уведомления", async () => {
  const { deps, query, append } = fixture();
  const first = await submitGateDraft(deps, author, "draft", 1, "submit");
  expect(await submitGateDraft(deps, author, "draft", 1, "submit")).toEqual(first);
  expect(first).toMatchObject({
    number: "ТЗА-27-00003", version: 2, state: "new",
    reaction_start_at: "2027-01-01T03:15:00.000Z", reaction_due_at: "2027-01-01T03:17:00.000Z",
  });
  expect(query.mock.calls.filter(([sql]) => sql.includes("update access_application"))).toEqual([
    [expect.any(String), ["draft", first.number, "building", "Северный въезд", "primary", "reserve",
      "regulation", first.submitted_at, first.reaction_start_at, first.reaction_due_at, 2, false, null, null, null, null]],
  ]);
  const notices = query.mock.calls.filter(([sql]) => sql.includes("insert into outbox"));
  expect(notices).toHaveLength(1);
  const payload = JSON.parse(String(notices[0]?.[1]?.[0]));
  expect(payload).toMatchObject([
    { personId: "author", accessApplicationId: "draft", isTest: true, vars: { number: first.number } },
    { personId: "primary", accessApplicationId: "draft", bot: "worker", isTest: true, vars: { number: first.number } },
  ]);
  expect(append).toHaveBeenCalledTimes(1);
});

it("подаёт заявку на общий шлагбаум без выбора помещения", async () => {
  const { deps, query } = fixture({ commonGate: true });
  const receipt = await submitGateDraft(deps, author, "draft", 1, "submit");
  expect(receipt.state).toBe("new");
  expect(query.mock.calls.some(([sql]) => sql.includes("from premises p"))).toBe(false);
});

it.each([{ noAssignment: true }, { noReserve: true }])("сохраняет черновик без номера, если назначение недоступно (%o)", async options => {
  const { deps, query } = fixture(options);
  await expect(submitGateDraft(deps, author, "draft", 1, "submit")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(query.mock.calls.some(([sql]) => /insert into number_sequence|update access_application|insert into outbox/.test(sql))).toBe(false);
});

it("использует дежурных и срок настроенного вида заявки на выбранное ограждение", async () => {
  const { deps, query } = fixture({ variant: { building: "building" } });
  const result = await submitGateDraft(deps, author, "draft", 1, "submit");
  expect(result.reaction_start_at).toBe("2027-01-01T03:10:00.000Z");
  expect(result.reaction_due_at).toBe("2027-01-01T03:19:00.000Z");
  expect(query.mock.calls.find(([sql]) => sql.includes("update access_application"))?.[1]).toEqual([
    "draft", result.number, "building", "Калитка", "primary", "reserve", null,
    result.submitted_at, result.reaction_start_at, result.reaction_due_at, 2, true, "Въезд гостя", null, "Гостевой въезд", null,
  ]);
});

it("сохраняет черновик без назначения, если его здание исключено настройками вида", async () => {
  const { deps, query } = fixture({ variant: { building: "other-building" } });
  await expect(submitGateDraft(deps, author, "draft", 1, "submit")).rejects.toMatchObject({
    code: "VALIDATION_FAILED", message: "Это помещение недоступно для выбранного вида заявки",
  });
  expect(query.mock.calls.some(([sql]) => sql.includes("insert into number_sequence"))).toBe(false);
});

it("повторная проверка доставки пропускает только автора или текущего дежурного в его области", async () => {
  const exec = { query: vi.fn().mockResolvedValue([{
    author_person_id: "author", assigned_person_id: "primary", building_id: "building", state: "new",
  }]) };
  fixture();
  const duty = (await recipientActor(exec, "primary"))!;
  expect(await gateNoticeAllowed(exec, author, "application", "resident")).toBe(true);
  expect(await gateNoticeAllowed(exec, author, "application", "staff")).toBe(false);
  expect(await gateNoticeAllowed(exec, duty, "application", "staff")).toBe(true);
  expect(await gateNoticeAllowed(exec, { ...duty, assignments: [] }, "application", "staff")).toBe(false);
  expect(await gateNoticeAllowed(exec, { ...duty, person: { ...duty.person, id: "previous-duty" } }, "application", "staff")).toBe(false);
});
