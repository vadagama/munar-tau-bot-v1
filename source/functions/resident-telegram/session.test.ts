import { assertEquals } from "@std/assert";
import type { DbClient } from "../../core/src/db/client.ts";
import type { ApiDeps } from "../api/deps.ts";
import { handle } from "./index.ts";

Deno.test("Mini App жителя проверяет 30 минут, продлевает сеанс только по POST", async () => {
  const checks: { idle: unknown; touch: boolean }[] = [];
  let expired = false;
  const started = new Date().toISOString();
  const db: DbClient = {
    close: async () => {},
    transaction: (job) => job(db),
    query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("insert into resident_registration_limit")) {
        return Promise.resolve([{ count: 1 } as T]);
      }
      checks.push({
        idle: params[1],
        touch: sql.startsWith("update resident_telegram_session"),
      });
      return Promise.resolve(expired ? [] : [{
        id: "session",
        telegram_id: "333",
        started_at: started,
        last_activity_at: started,
        expires_at: started,
        revoked_before: null,
      } as T]);
    },
  };
  const send = (method: string) => handle(
    new Request("https://edge.example/functions/v1/resident-telegram/v1/meta/session", {
      method,
      headers: { authorization: "Bearer " + "a".repeat(64) },
    }),
    () => undefined,
    () => Promise.resolve({ db } as ApiDeps),
  );
  assertEquals((await send("GET")).status, 200);
  assertEquals((await send("POST")).status, 200);
  expired = true;
  const response = await send("POST");
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "SESSION_EXPIRED");
  assertEquals(checks, [
    { idle: 1_800_000, touch: false },
    { idle: 1_800_000, touch: false },
    { idle: 1_800_000, touch: true },
    { idle: 1_800_000, touch: false },
  ]);
});
