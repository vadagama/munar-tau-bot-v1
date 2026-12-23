import { expect, it, vi } from "vitest";
import { listRegistry, listStaff, type RegistryDeps } from "./service.ts";
import type { Actor } from "../../pdp/types.ts";

const actor: Actor = {
  profile: { id: "p", personId: "n", language: "ru", isTest: false },
  person: { id: "n", fullName: "Имя", status: "active", isTest: false },
  assignments: [{ id: "a", role: "administrator", scopeBuildingIds: ["b1"],
    financialRights: false, registryExportRights: false, regulationsRights: false }],
  emulation: null,
};
function setup() {
  const query = vi.fn().mockResolvedValue([]);
  const deps: RegistryDeps = { db: { query, close: vi.fn(), transaction: vi.fn() }, audit: { append: vi.fn(), list: vi.fn() } };
  return { deps, query };
}
it("каталог жителей отличает предварительную запись от регистрации с доступом", async () => {
  const { deps, query } = setup();
  const imported = {
    status: "active", data_source: "initial_excel", linked_premises: [],
    registration_state: null, registration_id: null, registered_at: null, has_profile: false,
  };
  const approved = {
    ...imported, registration_id: "reg", registration_state: "approved",
    registered_at: "2026-10-21", has_profile: true, telegram_username: null,
  };
  query.mockResolvedValue([
    imported,
    { ...imported, data_source: "Внесено вручную" },
    { ...imported, data_source: null },
    { ...imported, registration_state: "pending_review" },
    approved,
    { ...approved, has_profile: false },
    { ...approved, status: "archived", registration_state: "withdrawn" },
    { ...approved, registration_state: "pending_review", has_confirmed_draft: true },
  ]);
  const rows = await listRegistry(deps, actor, "persons");
  expect(rows.map(row => row.registration_state)).toEqual([
    "registry_only", "registry_only", null, "pending_review",
    "approved", "registry_only", "withdrawn", "approved",
  ]);
  expect(rows[0]).toMatchObject({ registered_at: null, can_manage: false });
  expect(rows[4]).toMatchObject({ registered_at: "2026-10-21" });
  expect(rows[4]).not.toHaveProperty("has_profile");
  expect(rows[7]).not.toHaveProperty("has_confirmed_draft");
});

it("каталог сотрудников передаёт область администратора и признак тестовой персоны", async () => {
  const { deps, query } = setup();
  await listStaff(deps, actor);
  expect(query.mock.calls[0]![1]).toEqual([["b1"], false]);
  await listStaff(deps, { ...actor, person: { ...actor.person, isTest: true },
    emulation: { sessionId: "s", realPersonId: "r", realProfileId: "rp" } });
  expect(query.mock.calls[1]![1]).toEqual([["b1"], true]);
});
it("председатель читает весь ОСИ, исполнитель не получает доступ к каталогу", async () => {
  const { deps, query } = setup();
  await listStaff(deps, { ...actor, assignments: [{ ...actor.assignments[0]!, role: "chairman", scopeBuildingIds: undefined }] });
  expect(query.mock.calls[0]![1]).toEqual([null, false]);
  query.mockClear();
  await expect(listStaff(deps, { ...actor, assignments: [{ ...actor.assignments[0]!, role: "executor" }] })).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
});
