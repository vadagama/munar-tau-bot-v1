import { expect, it, vi } from "vitest";
import type { Actor } from "../../pdp/types.ts";
import type { DbClient } from "../../db/client.ts";
import { MemoryAuditRepo } from "../../testing/memory.ts";
import { createGateDraft, getGateDraft } from "./gate-drafts.ts";

const actor: Actor = {
  person: { id: "author", fullName: "", status: "active", isTest: true },
  profile: { id: "profile", personId: "author", language: "ru", isTest: true },
  assignments: [],
  emulation: null,
};

it("ищет черновик только по автору и режиму, не раскрывая существование чужого черновика", async () => {
  const exec = { query: vi.fn().mockResolvedValue([]) };

  await expect(getGateDraft(exec, actor, "draft")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(exec.query).toHaveBeenCalledWith(
    expect.stringContaining("where id = $1 and author_person_id = $2 and is_test = $3"),
    ["draft", "author", true],
  );
});

it("не читает данные для архивной персоны даже при совпадении автора", async () => {
  const exec = { query: vi.fn() };
  const archived: Actor = { ...actor, person: { ...actor.person, status: "archived" } };

  await expect(getGateDraft(exec, archived, "draft")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(exec.query).not.toHaveBeenCalled();
});

it("повтор создания возвращает тот же черновик и пишет аудит один раз", async () => {
  const form = {
    premises_id: "11111111-1111-4111-8111-111111111111",
    barrier_id: "22222222-2222-4222-8222-222222222222",
    plate_number: "123 ABC 02",
    arrival_mode: "scheduled",
    expected_arrival_at: "2026-12-10T23:45:00+05:00",
  };
  let savedKey: { request_hash: unknown; response: unknown } | undefined;
  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    if (sql.includes("select public.audience_clock()") || sql.includes("pg_advisory_xact_lock")) return [];
    if (sql.includes("from idempotency_key")) return savedKey ? [savedKey] : [];
    if (sql.includes("from premises p")) return [{ building_id: "building" }];
    if (sql.includes("insert into access_application")) return [{ id: "draft" }];
    if (sql.includes("insert into idempotency_key")) {
      savedKey = { request_hash: params[2], response: params[3] };
      return [];
    }
    if (sql.includes("from access_application")) return [{
      ...form,
      id: "draft",
      kind: "gate_opening",
      state: "draft",
      version: 1,
      created_at: new Date("2026-12-10T15:00:00Z"),
      expected_arrival_at: new Date(form.expected_arrival_at),
      track_url: null,
    }];
    throw new Error(`Неожиданный запрос: ${sql}`);
  });
  const db: DbClient = {
    query: query as DbClient["query"],
    transaction: callback => callback({ query: query as DbClient["query"] }),
    close: async () => {},
  };
  const audit = new MemoryAuditRepo();
  const append = vi.spyOn(audit, "append");
  const deps = { db, audit };

  const first = await createGateDraft(deps, actor, form, "draft-key");
  expect(await createGateDraft(deps, actor, form, "draft-key")).toEqual(first);
  expect(first).toMatchObject({ id: "draft", expected_arrival_at: "2026-12-10T18:45:00.000Z" });
  expect(query.mock.calls.filter(([sql]) => sql.includes("insert into access_application"))).toHaveLength(1);
  expect(append).toHaveBeenCalledTimes(1);
  expect(append.mock.calls[0]?.[1].after).toEqual({ kind: "gate_opening", state: "draft" });
});
