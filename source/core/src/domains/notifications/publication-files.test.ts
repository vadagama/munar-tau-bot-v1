import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { makeTestActor } from "../../testing/actors.ts";
import { enqueuePublicationFiles, resolvePublicationFile } from "./publication-files.ts";

function fixture() {
  const source = { id: "photo", filename: "Фото.png", mime: "image/png", bucket: "internal", storage_path: "selected/photo", source: "publication" };
  const query = vi.fn(async (sql: string, _params?: readonly unknown[]) => sql.startsWith("with selected") ? [source] : []);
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
    { key: "broadcast:file:photo", text: "Фото.png", ref: { ...ref, publicationAttachmentId: "photo" } },
  ]);
  expect(query.mock.calls[1]?.[0]).toContain("'simulator' else 'telegram'");
});

it("подписывает только готовое вложение, найденное по публикации и файлу", async () => {
  const deps = fixture();
  const storage = { put: vi.fn(), info: vi.fn(), sign: vi.fn(async () => "https://storage.example/file") };
  const actor = makeTestActor("chairman", []);
  await expect(resolvePublicationFile(deps, storage, actor, { publicationId: "report", publicationAttachmentId: "photo" }))
    .resolves.toEqual({ filename: "Фото.png", mime: "image/png", url: "https://storage.example/file" });
  expect(deps.query.mock.calls[0]?.[1]).toEqual(["report", null, "photo"]);
  expect(storage.sign).toHaveBeenCalledWith("internal", "selected/photo", 300);
  deps.query.mockResolvedValueOnce([]);
  await expect(resolvePublicationFile(deps, storage, actor, { publicationId: "report", publicationAttachmentId: "removed" })).resolves.toBeNull();
  expect(storage.sign).toHaveBeenCalledOnce();
});
