import { assertEquals } from "@std/assert";
import { createHmac } from "node:crypto";
import { makeTestActor } from "../../core/src/testing/actors.ts";
import type { DbClient } from "../../core/src/db/client.ts";
import type { ApiDeps } from "../api/deps.ts";
import { handleWorker } from "./index.ts";
import { canOpenRequests, matchWorkerRoute } from "./access.ts";
const origin = "https://worker.test";
const base = "https://edge.test/functions/v1/worker-telegram";
const session = "/v1/worker/telegram/session";
const secret = "f".repeat(64);
const workerToken = "123:worker";
const env = (key: string) =>
  ({
    WORKER_TELEGRAM_ORIGIN: origin,
    WORKER_TELEGRAM_SESSION_SECRET: secret,
    TELEGRAM_WORKER_BOT_TOKEN: workerToken,
  } as Record<string, string>)[key];
function launch(token: string) {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: '{"id":333}',
  });
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  fields.set(
    "hash",
    createHmac("sha256", key).update(
      [...fields].map((pair) => pair.join("=")).join("\n"),
    ).digest("hex"),
  );
  return fields.toString();
}
Deno.test("Маршруты работ сотрудника и порог доступа к обращениям", () => {
  for (const role of ["executor", "duty", "tech_admin"] as const) {
    assertEquals(canOpenRequests(makeTestActor(role, [])), false);
  }
  for (const role of ["deputy", "administrator", "chairman"] as const) {
    assertEquals(canOpenRequests(makeTestActor(role, [])), true);
  }
  assertEquals(matchWorkerRoute("GET", "/v1/incidents"), null);
  assertEquals(matchWorkerRoute("GET", "/v1/notifications/failures"), null);
  assertEquals(matchWorkerRoute("POST", "/v1/requests"), null);
  assertEquals(
    matchWorkerRoute("GET", "/v1/requests")?.route.path,
    "/v1/requests",
  );
});
Deno.test("Worker Mini App разделяет подписи ботов, применяет роль и отзывает сеанс", async () => {
  let actor = makeTestActor("executor", []);
  const started_at = new Date().toISOString();
  let hash: unknown;
  let touches = 0;
  const db: DbClient = {
    close: async () => {},
    transaction: (job) => job(db),
    query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      const result = {
        id: "session",
        profile_id: actor.profile.id,
        telegram_user_id: "333",
        started_at,
        last_activity_at: started_at,
      };
      if (sql.startsWith("insert into worker_telegram_session")) {
        if (hash) return Promise.resolve([]);
        hash = params[1];
        return Promise.resolve([result as T]);
      }
      if (sql.includes("set revoked_at=")) {
        hash = undefined;
        return Promise.resolve([]);
      }
      if (sql.includes("worker_telegram_session")) {
        if (sql.startsWith("update worker_telegram_session set last_activity_at")) touches++;
        return Promise.resolve(hash && hash === params[0] ? [result as T] : []);
      }
      return Promise.resolve([]);
    },
  };
  const send = (path: string, options: RequestInit = {}) =>
    handleWorker(
      new Request(base + path, {
        ...options,
        headers: { origin, ...options.headers },
      }),
      env,
      () => Promise.resolve({ db } as ApiDeps),
      () => Promise.resolve(actor),
    );
  const open = (token: string, nonce = "a".repeat(64)) =>
    send(session, {
      method: "POST",
      body: JSON.stringify({ init_data: launch(token), exchange_nonce: nonce }),
    });
  assertEquals((await open("456:resident")).status, 401);
  assertEquals(
    (await send("/v1/meta/me", { headers: { origin: "https://other.test" } }))
      .status,
    403,
  );
  const issued = await open(workerToken);
  assertEquals(issued.status, 200);
  const { token } = await issued.json();
  const auth = { headers: { authorization: "Bearer " + token } };
  assertEquals((await open(workerToken, "b".repeat(64))).status, 401);
  assertEquals((await send("/v1/meta/me", auth)).status, 200);
  assertEquals((await send("/v1/requests", auth)).status, 404);
  assertEquals((await send("/v1/meta/session", auth)).status, 200);
  assertEquals(touches, 0);
  assertEquals((await send("/v1/meta/session", { ...auth, method: "POST" })).status, 200);
  assertEquals(touches, 1);
  assertEquals((await send("/v1/incidents", auth)).status, 404);
  actor = { ...actor, assignments: [] };
  assertEquals((await send("/v1/meta/me", auth)).status, 401);
  assertEquals((await send("/v1/meta/me", auth)).status, 401);
});
