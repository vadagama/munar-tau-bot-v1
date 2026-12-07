import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { B1, makeTestActor } from "../../testing/actors.ts";
import { getPublication, listPublications, transitionPublication, type Publication } from "./service.ts";

const chair = makeTestActor("chairman", [B1]);
const draft: Publication = {
  id: "draft", kind: "announcement", state: "draft", version: 3, is_test: chair.person.isTest,
  title: "Черновик", body: "Текст", created_by: chair.person.id,
  common_work_id: null, requires_document: false, approved_by: null, publish_at: null,
};
function fixture(publication = draft) {
  let current = publication;
  const db: DbClient = {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      if (sql.startsWith("select * from publication where id")) return [current] as T[];
      if (sql.startsWith("select * from publication where is_test")) {
        return (current.state === "deleted" && sql.includes("state<>'deleted'") ? [] : [current]) as T[];
      }
      if (sql.startsWith("select building_id from publication_scope")) return [{ building_id: B1 }] as T[];
      if (sql.startsWith("update publication set state=")) {
        current = { ...current, state: String(params?.[1]), version: current.version + 1 };
        return [current] as T[];
      }
      return [];
    },
    transaction: fn => fn(db),
    close: async () => {},
  };
  return { db, audit: { append: vi.fn(), list: vi.fn() } };
}
const deletion = { action: "delete", expected_version: 3 };

it.each(["announcement", "financial_report"])("архивирует %s без причины", async kind => {
  const deps = fixture({ ...draft, kind, state: "published" });
  await expect(transitionPublication(deps, chair, draft.id, { action: "archive", expected_version: 3 }, "archive-no-reason"))
    .resolves.toMatchObject({ state: "archived" });
});

it("скрывает черновик и его вложения через проверку доступа к публикации, сохраняя аудит", async () => {
  const deps = fixture();
  await expect(getPublication(deps, chair, draft.id)).resolves.toMatchObject({ can_delete: true });
  await expect(transitionPublication(deps, chair, draft.id, deletion, "delete-draft")).resolves.toMatchObject({ state: "deleted", version: 4 });
  expect(deps.audit.append).toHaveBeenCalledOnce();
  await expect(getPublication(deps, chair, draft.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(listPublications(deps, chair)).resolves.toEqual([]);
});

it.each([{ state: "published" }, { state: "scheduled" }, { kind: "financial_report" }, { published_at: "2026-11-01T00:00:00Z" }])(
  "не удаляет материалы из другого процесса: %j", async changes => {
    const deps = fixture({ ...draft, ...changes });
    await expect(transitionPublication(deps, chair, draft.id, { ...deletion, reason: "Проверка" }, "delete-protected"))
      .rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    expect(deps.audit.append).not.toHaveBeenCalled();
  },
);
