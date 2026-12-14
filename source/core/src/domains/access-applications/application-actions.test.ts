import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { MemoryAuditRepo } from "../../testing/memory.ts";
import { applicationActions } from "./application-actions.ts";
import type { GateCard } from "./gate-queries.ts";
import { acceptGateApplication, sweepGateReactions } from "./gate-reaction.ts";

const actor: Actor = {
  person: { id: "person", status: "active", isTest: true, fullName: "" },
  profile: { id: "profile", personId: "person", language: "ru", isTest: true },
  assignments: [], emulation: null,
};
const duty: Actor = {
  ...actor, person: { ...actor.person, id: "duty" },
  assignments: [{ id: "assignment", role: "duty", scopeBuildingIds: ["building"], financialRights: false,
    registryExportRights: false, regulationsRights: false }],
};

it("только автор подтверждает результат и может ответить на уточнение", () => {
  const card = { state: "awaiting_confirmation", author_person_id: "person",
    assigned_person_id: "duty", building_id: "building" } as GateCard;
  expect(applicationActions(actor, card)).toEqual(["message", "request_cancel", "confirm", "return"]);
  expect(applicationActions(duty, card)).toEqual(["message"]);
  expect(applicationActions(actor, { ...card, state: "need_clarification" })).toContain("answer");
  expect(applicationActions(actor, { ...card, state: "closed" })).toEqual([]);
});

it("передача резервному выполняется один раз и закрывает старому дежурному принятие", async () => {
  let assigned = "duty";
  const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    if (sql.includes("skip locked")) return assigned === "duty" ? [{
      id: "app", number: "ТЗА-26-00001", assigned_person_id: assigned,
      reserve_person_id: "reserve", is_test: true, building_id: "building",
    }] : [];
    if (sql.includes("set assigned_person_id=reserve_person_id")) { assigned = "reserve"; return []; }
    if (sql.includes("insert into outbox")) return [];
    if (sql.includes("for update") && params?.[2] !== assigned) return [];
    throw new Error(`Неожиданный запрос: ${sql}`);
  });
  const exec = { query: query as DbClient["query"] };
  const db: DbClient = { ...exec, transaction: cb => cb(exec), close: async () => {} };
  const audit = new MemoryAuditRepo();
  const append = vi.spyOn(audit, "append");
  const deps = { db, audit };
  expect(await sweepGateReactions(deps)).toBe(1);
  expect(await sweepGateReactions(deps)).toBe(0);
  await expect(acceptGateApplication(deps, duty, "app", 1)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(append).toHaveBeenCalledTimes(1);
  const notice = query.mock.calls.find(([sql]) => sql.includes("insert into outbox"));
  expect(JSON.parse(String(notice?.[1]?.[0]))).toMatchObject({ personId: "reserve", isTest: true, bot: "worker" });
});

it.each(["new", "in_work", "need_clarification", "awaiting_confirmation", "rework"])(
  "председатель напрямую отменяет свои и чужие заявки в состоянии %s", state => {
    const chairman: Actor = { ...actor, assignments: [{ ...duty.assignments[0]!, role: "chairman" }] };
    for (const author of ["person", "resident"]) {
      for (const requested of [false, true]) {
        const card = { state, author_person_id: author, assigned_person_id: author,
          cancellation_requested: requested, building_id: "building" } as GateCard;
        const actions = applicationActions(chairman, card);
        expect(actions.filter(action => action === "cancel")).toHaveLength(1);
        expect(actions).not.toContain("request_cancel");
      }
    }
  },
);
