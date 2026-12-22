import { expect, it } from "vitest";
import { listTasks, listWorkerTasks } from "./service.ts";
import type { TaskRow } from "./access.ts";
import type { RequestRow } from "../requests/access.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { B1, B2, makeTestActor } from "../../testing/actors.ts";

const task = { id: "t", request_id: "r", building_ids: [B1], is_test: true, assignee_person_id: "worker" } as TaskRow;
const request: RequestRow = { premises_id: null, version: 1, kind: "request", confirmation_version: 0, id: "r", number: "З-26-42", author_person_id: "resident", building_id: B1,
  state: "in_work", is_test: true, complaint_subject_person_id: null, complaint_route: "standard" };
function deps(row = request, taskRow = task) {
  return { db: { query: async (sql: string) => sql.includes("from task t") ? [taskRow] : [row] } } as RegistryDeps;
}
it("список заданий содержит номер обращения для управляющего", async () => {
  const result = await listTasks(deps(), makeTestActor("administrator", [B1], { isTest: true }));
  expect(result[0]?.linked_request).toEqual({ id: "r", number: "З-26-42" });
});
it.each([
  ["worker", request],
  ["admin-other-building", { ...request, building_id: B2 }],
  ["admin-chairman-complaint", { ...request, complaint_route: "chairman" }],
  ["admin-subject", { ...request, complaint_subject_person_id: "worker" }],
  ["admin-draft", { ...request, state: "draft" }],
  ["admin-other-environment", { ...request, is_test: false }],
] as const)("номер обращения не раскрывается: %s", async (kind, row) => {
  const actor = makeTestActor(kind === "worker" ? "executor" : "administrator", [B1], { isTest: true, personId: "worker" });
  const result = await listTasks(deps(row as RequestRow), actor);
  expect(result[0]?.linked_request).toBeNull();
});
it("общее задание без прямого обращения возвращает пустую ссылку", async () => {
  const dependency = { db: { query: async () => [{ ...task, request_id: null }] } } as unknown as RegistryDeps;
  const result = await listTasks(dependency, makeTestActor("chairman", [], { isTest: true }));
  expect(result[0]?.linked_request).toBeNull();
});

it("управляющий видит задание общей территории с учётом ограничений исходного обращения", async () => {
  const territory = { ...request, building_id: null };
  const territoryTask: TaskRow = {
    ...task, building_ids: [], territory_request: {
      buildingId: null, authorId: "resident", isTest: true, state: "in_work",
      participant: false, activeAuthor: false, complaintSubjectId: null,
    },
  };
  const actor = makeTestActor("administrator", [B1], { isTest: true });
  const items = await listTasks(deps(territory, territoryTask), actor);
  expect(items[0]?.linked_request).toEqual({ id: "r", number: "З-26-42" });
  expect(items[0]).not.toHaveProperty("territory_request");
  expect(await listTasks(deps(territory, {
    ...territoryTask, territory_request: { ...territoryTask.territory_request!, chairmanOnly: true },
  }), actor)).toEqual([]);
});

it("рабочий список сохраняет область назначения и отбирает отчёты исполнителя", async () => {
  const actor = makeTestActor("executor", [B1], { isTest: true, personId: "worker" });
  const dependency = { db: { query: async (sql: string, params: unknown[]) => {
    if (sql.includes("select t.*")) {
      expect(params.slice(4)).toEqual(["worker", true, true, false, null]);
      return [task, { ...task, id: "reassigned" }];
    }
    if (sql.includes("from request where")) return [request];
    if (sql.includes("from task_report")) {
      expect(params[1]).toBe("worker");
      return [{ task_id: task.id, version: 1, performed_at: "2026-12-12T10:00:00Z", result: "Данные отчёта" }];
    }
    if (sql.includes("from task_log")) return [{ task_id: task.id, id: 1 }];
    expect(params).toEqual([[task.id, "reassigned"], "worker", true]);
    return [{ id: task.id, building: "Дом 12", kind: "apartment", room: "7", urgent: true }];
  } } } as RegistryDeps;
  const result = await listWorkerTasks(dependency, actor);
  expect(result).toEqual([expect.objectContaining({
    id: task.id, linked_request: null, work_place: "Дом 12, квартира 7", urgent: true,
    log: [{ task_id: task.id, id: 1 }],
    reports: [{ version: 1, performed_at: "2026-12-12T10:00:00Z", created_at: undefined }],
  })]);
});
