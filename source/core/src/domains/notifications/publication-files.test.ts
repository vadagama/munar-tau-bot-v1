import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { makeTestActor } from "../../testing/actors.ts";
import { enqueuePublicationFiles, resolvePublicationFile } from "./publication-files.ts";

function fixture(photoOnly = false) {
  const source = { id: "photo", filename: "Фото.png", mime: "image/png", bucket: "internal", storage_path: "selected/photo", source: "publication" };
  const doc = { ...source, id: "doc", filename: "Отчёт.pdf", mime: "application/pdf", storage_path: "selected/doc" };
  const query = vi.fn(async (sql: string, _params?: readonly unknown[]) => sql.startsWith("with selected") ? (photoOnly ? [source] : [source, doc]) : []);
  const db = { query } as unknown as DbClient;
  return { db, query, audit: { append: vi.fn(), list: vi.fn() } };
}

it("ставит вложение в независимую очередь с версией и аудиторией публикации", async () => {
  const { db, query } = fixture();
  const ref = { publicationId: "report", financialVersionId: "release", buildingIds: ["building"] };
  await enqueuePublicationFiles(db, "profile", "broadcast", "publication", ref, 1);
  expect(query.mock.calls[0]?.[1]).toEqual(["report", "release", null]);
  const args = query.mock.calls[1]?.[1];
  expect(JSON.parse(String(args?.[1]))).toEqual([
    { key: "broadcast:file:doc", text: "Отчёт.pdf", ref: { ...ref, publicationAttachmentId: "doc" } },
  ]);
  expect(query.mock.calls[1]?.[0]).toContain("'simulator' else 'telegram'");
});

it("подписывает только готовое вложение, найденное по публикации и файлу", async () => {
  const deps = fixture();
  const storage = { put: vi.fn(), info: vi.fn(), sign: vi.fn(async () => "https://storage.example/file") };
  const actor = makeTestActor("chairman", []);
  await expect(resolvePublicationFile(deps, storage, actor, { publicationId: "report", publicationAttachmentId: "doc" }))
    .resolves.toEqual({ filename: "Отчёт.pdf", mime: "application/pdf", url: "https://storage.example/file" });
  expect(deps.query.mock.calls[0]?.[1]).toEqual(["report", null, "doc"]);
  expect(storage.sign).toHaveBeenCalledWith("internal", "selected/doc", 300);
  deps.query.mockResolvedValueOnce([]);
  await expect(resolvePublicationFile(deps, storage, actor, { publicationId: "report", publicationAttachmentId: "removed" })).resolves.toBeNull();
  expect(storage.sign).toHaveBeenCalledOnce();
});

it("пропускает фотографии при постановке отчёта в очередь и при доставке ранее созданной записи", async () => {
  const deps = fixture(true);
  const ref = { publicationId: "report", publicationAttachmentId: "photo" };
  await enqueuePublicationFiles(deps.db, "profile", "broadcast", "work.report", ref, 1);
  expect(deps.query).toHaveBeenCalledOnce();
  const storage = { put: vi.fn(), info: vi.fn(), sign: vi.fn() };
  await expect(resolvePublicationFile(deps, storage, makeTestActor("chairman", []), ref)).resolves.toBeNull();
  expect(storage.sign).not.toHaveBeenCalled();
});
