import { expect, it } from "vitest";
import { B1, makeTestActor } from "../../testing/actors.ts";
import { residentFeed } from "./resident-feed.ts";

it("PUB-01/03: лента исключает чужой дом и служебные данные даже для председателя", async () => {
  const actor = makeTestActor("chairman", [B1]);
  const row = { building_ids: [B1], is_test: false, kind: "announcement", state: "published",
    title: "Новость", body: "Текст", published_at: "2026-01-01", member: true };
  const db = { async query<T>(sql: string): Promise<T[]> {
    if (sql.includes("from financial_publication_version")) return [{ publication_id: "fin", title: "Выпуск",
      body: "Баланс", building_ids: [B1], published_at: "2026-02-01" }] as T[];
    if (sql.includes("from publication p")) return [
      { ...row, id: "news" }, { ...row, id: "other", member: false },
      { ...row, id: "fin", kind: "financial_report", title: "Черновик" },
      { ...row, id: "hidden", kind: "financial_report" },
    ] as T[];
    return [];
  } };
  expect(await residentFeed(db, actor)).toEqual([
    { id: "fin", title: "Выпуск", body: "Баланс" },
    { id: "news", title: "Новость", body: "Текст" },
  ]);
});
