import { expect, it, vi } from "vitest";
import type { Actor } from "../../pdp/types.ts";
import type { DbClient } from "../../db/client.ts";
import { prepareFile } from "../requests/files.ts";
import { MemoryAuditRepo } from "../../testing/memory.ts";
import { createPassDraft, listPassRecipients, submitPassDraft } from "./pass-applications.ts";

const authorId = "11111111-1111-4111-8111-111111111111";
const recipientId = "22222222-2222-4222-8222-222222222222";
const premisesId = "33333333-3333-4333-8333-333333333333";
const actor: Actor = {
  person: { id: authorId, fullName: "", status: "active", isTest: true },
  profile: { id: "profile", personId: authorId, isTest: true, language: "ru" },
  assignments: [], emulation: null,
};
function depsFor(query: DbClient["query"]) {
  return { db: { query, transaction: cb => cb({ query }), close: async () => {} } as DbClient, audit: new MemoryAuditRepo() };
}

it("при подаче постоянного пропуска перепроверяет связь получателя и требует фото для подъезда", async () => {
  const query = vi.fn(async (sql: string) => {
    if (/audience_clock|pg_advisory_xact_lock|from idempotency_key/.test(sql)) return [];
    if (sql.includes("from access_application a")) return [{
      id: "draft", author_person_id: authorId, version: 1, state: "draft", kind: "entrance_pass",
      premises_id: premisesId, recipient_person_id: recipientId,
    }];
    if (sql.includes("from connection c join premises")) return [{ id: premisesId, entrance: 2 }];
    if (sql.includes("from connection c join person")) return [{ id: recipientId, full_name: "Алия" }];
    if (sql.includes("from attachment")) return [];
    if (sql.includes("from premises p")) return [{ building_id: "building" }];
    if (sql.startsWith("select clock_timestamp")) return [{ at: "2027-01-01T00:00:00Z" }];
    throw new Error(`Неожиданный запрос ${sql}`);
  });
  await expect(submitPassDraft(depsFor(query as DbClient["query"]), actor, "draft", 1, "submit"))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED", message: "Приложите фотографию получателя" });
  expect(query.mock.calls.some(([sql]) => sql.includes("insert into number_sequence"))).toBe(false);
});

it("паркинг проверяет место заявителя и сохраняет госномер без данных водителя", async () => {
  const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    if (/audience_clock|pg_advisory_xact_lock|from idempotency_key|insert into idempotency_key/.test(sql)) return [];
    if (sql.includes("from connection c join premises")) return [{ id: premisesId }];
    if (sql.includes("from access_application_assignment")) return [{ kind: "parking_access" }];
    if (sql.includes("from premises p")) return [{ building_id: "building" }];
    if (sql.includes("join person n")) return [];
    if (sql.includes("insert into access_application") && params?.length === 13) return [{ id: "draft", version: 1 }];
    throw new Error(`Неожиданный запрос ${sql}`);
  });
  const draft = await createPassDraft(depsFor(query as DbClient["query"]), actor, {
    kind: "parking_access", premises_id: premisesId, plate_number: "123 ABC 02",
  }, "create");
  expect(draft).toEqual({ id: "draft", version: 1 });
  const insert = query.mock.calls.find(([sql]) => sql.includes("insert into access_application"));
  expect(insert?.[1]).toEqual(["parking_access", authorId, premisesId, true, "123 ABC 02", actor.person.id, actor.person.fullName, null, null, null, null, null, null]);
});

it("не раскрывает получателей парковочного места, если собственник не связан с ним", async () => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("from connection c join premises")) return [];
    throw new Error("Запрос получателей не должен выполняться");
  });
  await expect(listPassRecipients({ query: query as DbClient["query"] }, actor, premisesId, "parking_access"))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(query).toHaveBeenCalledTimes(1);
});

it("сохраняет черновик клининга с выбранным зданием без связи с помещением", async () => {
  const query = vi.fn(async (sql: string, _params?: readonly unknown[]) => {
    if (/audience_clock|pg_advisory_xact_lock|from idempotency_key|insert into idempotency_key/.test(sql)) return [];
    if (sql.includes("from building_with_address")) return [{ id: premisesId, label: "Дом 7" }];
    if (sql.includes("access_application_assignment")) return [];
    if (sql.includes("insert into access_application")) return [{ id: "draft", version: 1 }];
    throw new Error(`Неожиданный запрос: ${sql}`);
  });
  await expect(createPassDraft(depsFor(query as DbClient["query"]), actor, {
    kind: "cleaning", target_building_id: premisesId,
  }, "create-cleaning")).resolves.toEqual({ id: "draft", version: 1 });
  expect(query.mock.calls.find(([sql]) => sql.includes("insert into access_application"))?.[1]).toEqual([
    "cleaning", authorId, null, true, null, null, null, null, null, null, null, null, premisesId,
  ]);
});

it.each(["cleaning", "entrance_pass"])("разрешает видео только для клининга (%s)", async kind => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("from access_application a")) return [{
      id: "draft", author_person_id: authorId, version: 1, state: "draft", kind,
    }];
    if (sql.includes("from file_policy")) return [{ max_bytes: 1000, max_per_message: 10, extensions: ["mp4"] }];
    if (sql.includes("select count(*)")) return [{ n: "0" }];
    if (sql.includes("insert into attachment")) return [];
    throw new Error(`Неожиданный запрос: ${sql}`);
  });
  const upload = prepareFile(depsFor(query as DbClient["query"]), actor, {
    owner_type: "access_application", owner_id: "draft", filename: "cleaning.mp4", size: 16, mime: "video/mp4",
  });
  if (kind === "cleaning") {
    await expect(upload).resolves.toMatchObject({ status: "incomplete" });
  } else {
    await expect(upload).rejects.toMatchObject({ code: "FILE_LIMIT" });
  }
});
