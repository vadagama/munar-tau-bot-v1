import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { B1, makeTestActor } from "../../testing/actors.ts";
import { completeFile, prepareFile, type FileStorage } from "../requests/files.ts";
import { releaseChecks, savePublication, type Publication } from "./service.ts";

const actor = makeTestActor("chairman", [B1]);
const draft: Publication = {
  id: "report", kind: "work_report", state: "draft", version: 1, is_test: actor.person.isTest,
  title: "Отчёт о работе", body: "", created_by: actor.person.id,
  common_work_id: null, requires_document: false, approved_by: null, publish_at: null,
};
const upload = { owner_type: "publication", owner_id: draft.id, filename: "report.pdf", size: 16, mime: "application/pdf" };
const attachment = { id: "file", owner_type: "publication", owner_id: draft.id, uploaded_by: actor.person.id,
  bucket: "resident", storage_path: "report/file", size_bytes: 16, mime: "application/pdf" };
const storage: FileStorage = {
  put: vi.fn(), sign: vi.fn(), info: async () => ({ size: 16, mime: "application/pdf" }),
};

function fixture(publication = draft, existingFiles: string[] = []) {
  const linked = new Set(existingFiles);
  let current = publication;
  const commands: string[] = [];
  const db: DbClient = {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      commands.push(sql);
      if (sql.startsWith("select * from publication where")) return [current] as T[];
      if (sql.startsWith("select id from building_with_address")) return [{ id: B1 }] as T[];
      if (sql.startsWith("insert into publication(")) {
        expect(params?.slice(0, 6)).toEqual(["Отчёт о работе", "Выполнен ремонт", "work_report", actor.person.isTest, false, null]);
        current = { ...publication, body: String(params?.[1]) };
        return [current] as T[];
      }
      if (sql.startsWith("select building_id")) return [{ building_id: B1 }] as T[];
      if (sql.startsWith("select * from attachment")) return [attachment] as T[];
      if (sql.includes("from file_policy")) return [{ max_bytes: 2000, max_per_message: 10, extensions: ["pdf"] }] as T[];
      if (sql.startsWith("select count(*)")) return [{ n: String(linked.size) }] as T[];
      if (sql.startsWith("select attachment_id")) {
        const ids = params?.[1] === undefined ? [...linked] : [...linked].filter(id => id === params[1]);
        return ids.map(attachment_id => ({ attachment_id })) as T[];
      }
      if (sql.startsWith("insert into publication_attachment")) linked.add(String(params?.[1]));
      if (sql.startsWith("update publication set version")) return [{ ...publication, version: 2 }] as T[];
      return [];
    },
    transaction: fn => fn(db),
    close: async () => {},
  };
  return { db, commands, audit: { append: vi.fn(), list: vi.fn() } };
}

it("сохраняет заполненный текст без скрытых полей названия и общей работы", async () => {
  const deps = fixture();
  await expect(savePublication(deps, actor, null, {
    kind: "work_report", body: "Выполнен ремонт", building_ids: [B1], requires_document: false,
  }, "standalone-report")).resolves.toMatchObject({ title: "Отчёт о работе", body: "Выполнен ремонт", common_work_id: null });
  expect(deps.commands.some(sql => sql.includes("from common_work"))).toBe(false);
});

it("закрепляет файл за самостоятельным отчётом один раз и разрешает выпуск без текста", async () => {
  const deps = fixture();
  await expect(releaseChecks(deps.db, draft, actor)).rejects.toThrow("Добавьте текст для жителей или вложение");
  await expect(prepareFile(deps, actor, upload)).resolves.toMatchObject({ status: "incomplete" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(completeFile(deps, storage, actor, attachment.id)).resolves.toMatchObject({ status: "complete" });
  }
  expect(deps.commands.filter(sql => sql.startsWith("insert into publication_attachment"))).toHaveLength(1);
  expect(deps.commands.filter(sql => sql.startsWith("update publication set version"))).toHaveLength(1);
  await expect(releaseChecks(deps.db, draft, actor)).resolves.toBeUndefined();
});

it("запрещает загружать файлы в опубликованный отчёт или отчёт из общей работы", async () => {
  await expect(prepareFile(fixture({ ...draft, state: "published" }), actor, upload)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  await expect(prepareFile(fixture({ ...draft, common_work_id: "work" }), actor, upload)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
});

it("принимает одиннадцатый файл публикации при лимите десять файлов на сообщение", async () => {
  const deps = fixture(draft, Array.from({ length: 10 }, (_, i) => `attached-${i}`));
  await expect(prepareFile(deps, actor, upload)).resolves.toMatchObject({ status: "incomplete" });
  await expect(completeFile(deps, storage, actor, attachment.id)).resolves.toMatchObject({ status: "complete" });
});
