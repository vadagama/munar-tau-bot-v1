import { expect, it, vi } from "vitest";
import type { DbClient, DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import type { GateCard } from "../access-applications/gate-queries.ts";
import { applicationTemplate, changeFavorite, getFavorite, listFavorites, templateWithCurrentTime } from "./service.ts";

const id = "12345678-1234-4123-8123-123456789abc";
const actor: Actor = {
  person: { id: "author", fullName: "", status: "active", isTest: true },
  profile: { id: "profile", personId: "author", language: "ru", isTest: true },
  assignments: [], emulation: null,
};
const card = {
  id, kind: "gate_opening", author_person_id: "author", state: "new", barrier_id: "barrier",
  plate_number: "217 ABC 02", arrival_mode: "scheduled", expected_arrival_at: "2026-12-13T12:05:00+05:00",
  track_url: "https://example.test/once", reaction_due_at: "2026-12-13T12:06:00+05:00",
} as GateCard;

it("сохраняет параметры подачи и исключает ссылку трека и служебный срок", () => {
  const snapshot = applicationTemplate(card);
  expect(snapshot).toMatchObject({ barrier_id: "barrier", plate_number: "217 ABC 02", expected_arrival_at: "2026-12-13T07:05:00.000Z" });
  expect(snapshot).not.toHaveProperty("track_url");
  expect(snapshot).not.toHaveProperty("reaction_due_at");
  expect(templateWithCurrentTime(snapshot, Date.parse("2026-12-13T07:06:00Z")))
    .toMatchObject({ arrival_mode: "scheduled", expected_arrival_at: null, barrier_id: "barrier" });
  expect(templateWithCurrentTime(snapshot, Date.parse("2026-12-13T07:00:00Z"))).toBe(snapshot);
});

it("повтор добавления после снятия звезды не восстанавливает шаблон", async () => {
  const keys = new Map<unknown, { request_hash: unknown; response: unknown }>();
  let present = false;
  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    if (sql.includes("from access_application")) return [card];
    if (sql.includes("from idempotency_key")) return keys.has(params[0]) ? [keys.get(params[0])] : [];
    if (sql.includes("insert into idempotency_key")) keys.set(params[0], { request_hash: params[2], response: params[3] });
    if (sql.includes("insert into resident_favorite")) {
      // postgres.js повторно сериализует строку при прямом приведении к jsonb.
      expect(sql).toContain("$5::text::jsonb");
      expect(JSON.parse(String(params[4]))).toMatchObject({ type: "application", kind: card.kind });
      present = true;
    }
    if (sql.includes("delete from resident_favorite")) present = false;
    if (sql.includes("select 1 from resident_favorite")) return present ? [{}] : [];
    return [];
  });
  const db = { query, transaction: (fn: (exec: DbExecutor) => unknown) => fn({ query } as DbExecutor) } as unknown as DbClient;
  await changeFavorite(db, actor, "application", id, true, "add");
  await changeFavorite(db, actor, "application", id, false, "remove");
  await expect(changeFavorite(db, actor, "application", id, true, "add")).resolves.toEqual({ favorited: false });
  await expect(getFavorite(db, actor, "application", id, false)).resolves.toEqual({ favorited: false });
  expect(query.mock.calls.filter(([sql]) => sql.includes("insert into resident_favorite"))).toHaveLength(1);
});

it("чужая запись не выдаёт скрытые поля шаблона и не может попасть в избранное", async () => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("from access_application")) return [{ ...card, author_person_id: "another" }];
    if (sql.includes("from resident_favorite")) return [{
      source_id: id, created_at: "2026-12-13T07:00:00Z", snapshot_version: 1, snapshot: applicationTemplate(card),
    }];
    return [];
  });
  const db = { query, transaction: (fn: (exec: DbExecutor) => unknown) => fn({ query } as DbExecutor) } as unknown as DbClient;
  await expect(changeFavorite(db, actor, "application", id, true, "add")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(getFavorite(db, actor, "application", id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(listFavorites(db, actor, "application", null)).resolves.toEqual({
    items: [{ source_id: id, kind: null, title: null, object_name: null, detail: null }], next_cursor: null,
  });
  expect(query).toHaveBeenCalledWith(expect.stringContaining("profile_id=$1 and is_test=$2 and source_type=$3"),
    ["profile", true, "application", null, null, 13]);
  expect(query.mock.calls.some(([sql]) => sql.includes("insert into resident_favorite"))).toBe(false);
});

it.each([
  { barrier_name: "Главный въезд", target_building_name: "Дом 19", expected: "Главный въезд" },
  { barrier_name: null, target_building_name: "Дом 19", expected: "Дом 19" },
  { barrier_name: null, target_building_name: null, expected: "Дом 19, квартира 12" },
])("показывает название доступного объекта заявки: $expected", async ({ expected, ...names }) => {
  const source = { ...card, ...names, premises_id: id };
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("from access_application")) return [source];
    if (sql.includes("from resident_favorite")) return [{
      source_id: id, created_at: "2026-12-13T07:00:00Z", snapshot_version: 1, snapshot: applicationTemplate(source),
    }];
    if (sql.includes("from premises")) return [{ building_name: "Дом 19", kind: "apartment", number: "12" }];
    return [];
  });
  await expect(listFavorites({ query } as unknown as DbClient, actor, "application", null)).resolves.toMatchObject({
    items: [{ kind: "gate_opening", object_name: expected, detail: "217 ABC 02" }],
  });
});
