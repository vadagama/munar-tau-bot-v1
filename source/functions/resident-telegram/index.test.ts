import { assert, assertEquals } from "@std/assert";
import { createHmac } from "node:crypto";
import { makeTestActor } from "../../core/src/testing/actors.ts";
import type { DbClient } from "../../core/src/db/client.ts";
import type { ApiDeps } from "../api/deps.ts";
import { handleResidentTelegram, matchResidentRoute } from "./index.ts";

const path = "/v1/resident/telegram/session";
const base = "https://edge.test/functions/v1/resident-telegram";
const origin = "https://resident.test";
const botToken = "123:test";
const env = (key: string) => ({
  RESIDENT_TELEGRAM_ORIGIN: origin, TELEGRAM_BOT_TOKEN: botToken,
  RESIDENT_TELEGRAM_SESSION_SECRET: "f".repeat(64),
} as Record<string, string>)[key];

function signed(startParam = "poll_10000000-0000-4000-8000-000000000001") {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    start_param: startParam,
    user: '{"id":456}',
  });
  const key = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", key).update([...fields].map(entry => entry.join("=")).join("\n")).digest("hex");
  fields.set("hash", hash);
  return fields.toString();
}

const actor = makeTestActor("chairman", []);
const time = new Date().toISOString();

function fixture() {
  let active = true;
  let expired = false;
  let resolveActor = true;
  let binding: { hash: string; profileId: string | null } | undefined;
  const db: DbClient = {
    close: () => Promise.resolve(),
    transaction: operation => operation(db),
    query<T>(sql: string, args: readonly unknown[] = []): Promise<T[]> {
      const row = () => ({ id: "session", profile_id: binding!.profileId, telegram_user_id: "456", started_at: time, last_activity_at: time });
      if (sql.startsWith("insert into resident_telegram_session")) {
        if (binding) return Promise.resolve([]);
        binding = { hash: String(args[1]), profileId: args[3] as string | null };
        return Promise.resolve([row()] as T[]);
      }
      if (sql.includes("resident_telegram_session") && sql.includes("revoked_at=now()")) {
        active = false; return Promise.resolve([]);
      }
      if (sql.includes("resident_telegram_session")) {
        if (!binding || binding.hash !== args[0] || !active || expired) return Promise.resolve([]);
        return Promise.resolve([row()] as T[]);
      }
      return Promise.resolve([]);
    },
  };
  return {
    read: () => binding,
    loseProfile: () => { resolveActor = false; },
    expire: () => { expired = true; },
    send: (endpoint: string, options: RequestInit = {}) => handleResidentTelegram(
      new Request(base + endpoint, { ...options, headers: { origin, ...options.headers } }), env,
      () => Promise.resolve({ db } as ApiDeps),
      () => Promise.resolve(resolveActor ? actor : null),
    ),
  };
}
const open = (nonce: string, initData: string) => ({ method: "POST", body: JSON.stringify({ init_data: initData, exchange_nonce: nonce }) });
const auth = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

Deno.test("Telegram: переход в профиль читает данные владельца действующего сеанса", async () => {
  const app = fixture();
  const { token, start_param } = await (await app.send(path, open("e".repeat(64), signed("profile")))).json();
  assertEquals(start_param, "profile");
  const response = await app.send("/v1/meta/me?person_id=other", auth(token));
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("cache-control"), "no-store");
  const me = await response.json();
  assertEquals(me.person.full_name, actor.person.fullName);
  assertEquals(me.person.id, actor.person.id);
  assertEquals(me.assigned_roles, []);
  assertEquals(await app.send("/v1/meta/me").then(result => result.status), 401);
  app.loseProfile();
  assertEquals(await app.send("/v1/meta/me", auth(token)).then(result => result.status), 401);
});

Deno.test("Telegram: безопасный повтор, отказ при новом nonce и отзыв", async () => {
  const app = fixture();
  const init = signed(), nonce = "d".repeat(64);
  const first = await app.send(path, open(nonce, init));
  assertEquals(first.status, 200);
  assertEquals(first.headers.get("cache-control"), "no-store");
  const body = await first.json();
  assertEquals(body.profile_state, "ready");
  assertEquals(body.profile_id, actor.profile.id);
  assertEquals(body.start_param, "poll_10000000-0000-4000-8000-000000000001");
  assert(body.token !== app.read()!.hash);
  assertEquals((await (await app.send(path, open(nonce, init))).json()).token, body.token);
  assertEquals((await app.send(path, open("b".repeat(64), init))).status, 401);
  assertEquals((await app.send(path, { method: "DELETE", ...auth(body.token) })).status, 200);
  assertEquals((await app.send(path, auth(body.token))).status, 401);
  assertEquals((await app.send(path, open(nonce, init))).status, 401);
});

Deno.test("Telegram: незарегистрированный, просроченный и отозванный сеансы не читают карточки", async () => {
  const pending = fixture();
  pending.loseProfile();
  const pendingBody = await (await pending.send(path, open("0".repeat(64), signed()))).json();
  assertEquals(pendingBody.profile_state, "registration_required");
  assertEquals((await pending.send("/v1/polls", auth(pendingBody.token))).status, 401);

  const app = fixture();
  const { token } = await (await app.send(path, open("b".repeat(64), signed()))).json();
  app.loseProfile();
  assertEquals((await app.send("/v1/polls", auth(token))).status, 401);
  const expired = fixture();
  const expiredBody = await (await expired.send(path, open("b".repeat(64), signed()))).json();
  expired.expire();
  assertEquals((await expired.send(path, auth(expiredBody.token))).status, 401);
});

Deno.test("Telegram: чужой origin, поддельный запуск и служебные маршруты отклоняются", async () => {
  const app = fixture();
  assertEquals((await app.send(path, { ...open("0".repeat(64), signed()), headers: { origin: "https://foreign.test" } })).status, 403);
  assertEquals((await app.send(path, open("0".repeat(64), signed() + "&user=%7B%7D"))).status, 401);
  assertEquals(app.read(), undefined);
  for (const [method, endpoint] of [
    ["GET", "/v1/settings/templates"], ["POST", "/v1/emulation/start"], ["POST", "/v1/requests/staff/search"],
    ["POST", "/v1/polls"], ["POST", "/v1/assistant/usage"], ["GET", "/v1/requests/anything/log"],
  ] as const) assertEquals(matchResidentRoute(method, endpoint), null);
  assertEquals(matchResidentRoute("GET", "/v1/publications/x/updates")?.route.path, "/v1/publications/:id/updates");
  assertEquals(matchResidentRoute("PATCH", "/v1/polls/x/answer")?.route.path, "/v1/polls/:id/answer");
});

Deno.test("Telegram: чтение чужой карточки и служебный переход из сеанса председателя отклоняются", async () => {
  const app = fixture();
  const { token } = await (await app.send(path, open("b".repeat(64), signed()))).json();
  const target = "/v1/requests/10000000-0000-4000-8000-000000000001";
  assertEquals((await app.send(target, auth(token))).status, 404);
  assertEquals((await app.send(target + "/transitions", {
    ...auth(token), method: "POST", body: JSON.stringify({ action: "admin_close" }),
  })).status, 403);
});
