import { expect, it } from "vitest";
import { requestResultSnapshot, selectResultReport } from "./results.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { RequestRow } from "../requests/access.ts";
import type { Actor } from "../../pdp/types.ts";

const manager: Actor = {
  person: { id: "manager", fullName: "Администратор", status: "active", isTest: false },
  profile: { id: "profile", personId: "manager", language: "ru", isTest: false },
  assignments: [{
    id: "assignment", role: "administrator", scopeBuildingIds: ["building"],
    financialRights: false, registryExportRights: false, regulationsRights: false,
  }],
  emulation: null,
};

it("выбор отчёта необязателен; проверяются принадлежность, принятие и область", async () => {
  const request: RequestRow = {
    id: "request", building_id: "building", premises_id: null, author_person_id: "resident",
    state: "in_work", is_test: false, version: 1, kind: "request", complaint_subject_person_id: null, confirmation_version: 0,
  };
  let queries = 0;
  const exec: DbExecutor = { async query<T>(sql: string, params?: unknown[]) {
    queries++;
    expect(sql).toContain("t.request_id=$1");
    expect(sql).toContain("t.state='accepted_admin'");
    expect(sql).toContain("order by version desc limit 1");
    expect(params?.[0]).toBe(request.id);
    return params?.[1] === "report" ? [{ id: "report", is_test: false }] as T[] : [];
  } };
  await expect(selectResultReport(exec, manager, request, undefined)).resolves.toBeUndefined();
  expect(queries).toBe(0);
  await expect(selectResultReport(exec, manager, request, "report")).resolves.toBe("report");
  await expect(selectResultReport(exec, manager, { ...request, building_id: null }, "report")).resolves.toBe("report");
  await expect(selectResultReport(exec, manager, { ...request, building_id: null, complaint_route: "chairman" }, "report"))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  await expect(selectResultReport(exec, manager, request, "other-report")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  await expect(selectResultReport(exec, manager, { ...request, building_id: "other" }, "report"))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
});

it("отменённое обязательное задание без замены блокирует передачу результата", async () => {
  const exec: DbExecutor = { async query<T>(sql: string) {
    if (sql.includes("from task t")) return [{ id: "canceled-task", request_id: "request", is_required: true, state: "canceled", report_id: null }] as T[];
    return [];
  } };
  await expect(requestResultSnapshot(exec, "request", true)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
});

it.each([false, true])("передача ответа исключает отменённые локальные задания из комплекта: принятый отчёт %s", async withReport => {
  const exec: DbExecutor = { async query<T>(sql: string, params?: unknown[]) {
    if (sql.includes("from task t")) return [
      { id: "canceled-task", request_id: "request", is_required: true, state: "canceled", document_required: true },
      ...(withReport ? [{ id: "accepted-task", request_id: "request", is_required: true, state: "accepted_admin", report_id: "report" }] : []),
    ] as T[];
    if (sql.includes("for update of o")) expect(params).toEqual(["request", withReport ? ["accepted-task"] : []]);
    return [];
  } };
  expect(await requestResultSnapshot(exec, "request", true, true)).toMatchObject({
    task_report_ids: withReport ? ["report"] : [],
    document_versions: [],
  });
});

it("передача ответа не пропускает обязательное задание общей работы", async () => {
  const exec: DbExecutor = { async query<T>(sql: string) {
    if (sql.includes("from common_work")) return [{ id: "work", state: "completed" }] as T[];
    if (sql.includes("from task t")) return [{ id: "task", common_work_id: "work", is_required: true, state: "canceled" }] as T[];
    return [];
  } };
  await expect(requestResultSnapshot(exec, "request", true, true)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
});

it("вопрос без заданий всё равно требует готового документального обязательства", async () => {
  const exec: DbExecutor = { async query<T>(sql: string) {
    if (sql.includes("for update of o")) return [{ id: "obligation", kind: "act", document_id: null }] as T[];
    if (sql.includes("from task t")) throw new Error("Вопрос не требует заданий");
    return [];
  } };
  await expect(requestResultSnapshot(exec, "request", false)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
});

it("пустой комплект вопроса не требует отчёта исполнителя", async () => {
  const exec: DbExecutor = { async query<T>() { return [] as T[]; } };
  expect(await requestResultSnapshot(exec, "request", false)).toEqual({ task_report_ids: [], task_results: [], document_versions: [] });
});
