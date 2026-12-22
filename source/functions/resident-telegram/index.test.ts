import { assert, assertEquals } from "@std/assert";
import { createHmac } from "node:crypto";
import { MemoryAdminRepo, MemoryAuditRepo, MemoryDb } from "../../core/src/testing/memory.ts";
import { MemoryAssistantRepo } from "../../core/src/testing/assistant.ts";
import { handle } from "./index.ts";
import { digest } from "./launch.ts";

const bot = "123:resident-fixture";
const id = "10000000-0000-4000-8000-000000000001";
const origin = "https://resident.test";

function signedLaunch(startParam = "request_" + id) {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)), start_param: startParam,
    user: JSON.stringify({ id: 456 }),
  });
  const key = createHmac("sha256", "WebAppData").update(bot).digest();
  fields.sort();
  const hash = createHmac("sha256", key).update([...fields].map(pair => pair.join("=")).join("\n")).digest("hex");
  fields.set("hash", hash);
  return fields.toString();
}

function residentAdmin() {
  const admin = new MemoryAdminRepo();
  admin.persons.set("person", { id: "person", fullName: "Тест", status: "active", isTest: false, phoneE164: "", comment: null });
  admin.profiles.set("profile", { id: "profile", personId: "person", telegramUserId: "456", supabaseUserId: null, archivedAt: null, isTest: false, language: "ru" });
  return admin;
}

Deno.test("Mini App жителя: запуск из уведомления, открытие карточки результата, повтор обмена и выход", async () => {
  let stored: unknown;
  let issuedLaunch: unknown;
  let revoked = false;
  class Sessions extends MemoryDb {
    override async query<T>(sql: string, args: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("insert into resident_telegram_session")) {
        if (args[1] === issuedLaunch) return [];
        issuedLaunch = args[1];
        assertEquals(args[0], "456");
        stored = args[2];
        return [{ id: "session" }] as T[];
      }
      if (sql.includes("from resident_telegram_session s")) {
        if (revoked || args[0] !== stored) return [];
        const started = new Date().toISOString();
        return [{ id: "session", telegram_id: "456", started_at: started, last_activity_at: started,
          expires_at: new Date(Date.now() + 43200000).toISOString(), revoked_before: null }] as T[];
      }
      if (sql.includes("set revoked_at=now()")) {
        assertEquals(args, ["session"]);
        revoked = true;
        return [];
      }
      if (sql.includes("set last_activity_at=now()")) return [];
      if (sql.startsWith("select id from profile where telegram_user_id")) {
        assertEquals(args, ["456"]);
        return [{ id: "profile" }] as T[];
      }
      if (sql.startsWith("select * from request where")) {
        if (args[0] !== id) return [];
        return [{ id, number: "ТЗ-1", state: "awaiting_confirmation", author_person_id: "person",
          premises_id: null, building_id: null, kind: "request", is_test: false, confirmation_version: 2 }] as T[];
      }
      if (sql.startsWith("select r.*,initiator.full_name")) return [{ id, number: "ТЗ-1", state: "awaiting_confirmation" }] as T[];
      if (sql.startsWith("select exists(select 1 from request_participant") || sql.includes("is_apartment")) return [{ active_author: true }] as T[];
      if (sql.startsWith("select version,payload,sent_at")) {
        assertEquals(args, [id, 2]);
        return [{ version: 2, payload: { summary: "Кран заменён" } }] as T[];
      }
      if (["from message m", "from attachment", "from request_participant where", "from rating where", "from request_log l"]
        .some(fragment => sql.includes(fragment))) return [];
      return await super.query(sql, args);
    }
  }
  const deps = { db: new Sessions(), admin: residentAdmin(), assistant: new MemoryAssistantRepo(), audit: new MemoryAuditRepo(), jwtKeys: [], cabinetOrigin: origin };
  const call = (path: string, options: RequestInit) => handle(
    new Request(origin + "/functions/v1/resident-telegram/v1/" + path, options),
    name => name === "TELEGRAM_BOT_TOKEN" ? bot : name === "RESIDENT_TELEGRAM_SESSION_SECRET" ? "f".repeat(64) : undefined, () => Promise.resolve(deps),
  );
  const init = signedLaunch();
  const open = { method: "POST", body: JSON.stringify({ init_data: init, exchange_nonce: "a".repeat(64) }) };
  const issued = await call("session", open);
  assertEquals(issued.status, 201);
  const { token, route } = await issued.json();
  assertEquals(route, "#requests/" + id);
  assert(typeof token === "string" && token.length === 64);
  assertEquals(stored, await digest(token));
  const headers = { authorization: "Bearer " + token };
  const list = await call("resident/requests", { headers });
  assertEquals(list.status, 200);
  assertEquals((await list.json()).items[0].number, "ТЗ-1");
  const card = await call("resident/" + route.slice(1), { headers });
  assertEquals(card.status, 200);
  const detail = await card.json();
  assertEquals([detail.id, detail.number, detail.can_act_as_author], [id, "ТЗ-1", true]);
  assertEquals(detail.confirmation, { version: 2, payload: { summary: "Кран заменён" } });
  const staffOnly = await call("tasks", { headers });
  assertEquals(staffOnly.status, 404);
  assertEquals((await staffOnly.json()).error.code, "NOT_FOUND");
  const replay = await call("session", open);
  assertEquals(replay.status, 200);
  assertEquals((await replay.json()).token, token);
  assertEquals((await call("session", { ...open, body: JSON.stringify({ init_data: init, exchange_nonce: "b".repeat(64) }) })).status, 401);
  assertEquals((await call("session", { method: "DELETE", headers })).status, 200);
  assertEquals((await call("resident/requests", { headers })).status, 401);
  assertEquals((await call("session", open)).status, 401);
});

Deno.test("Mini App жителя: просмотр своих помещений и доступов", async (t) => {
  const token = "c".repeat(64);
  const tokenHash = await digest(token);
  const startedAt = new Date().toISOString();
  const room = { premises_id: id, kind: "apartment", number: "12", code: "1", building_name: null };
  const connection = { ...room, id: "connection", role: "owner" };

  class ResidentDb extends MemoryDb {
    override async query<T>(sql: string, args: readonly unknown[] = []): Promise<T[]> {
      if (sql.includes("from resident_telegram_session s")) {
        if (args[0] !== tokenHash) return [];
        return [{ id: "session", telegram_id: "456", started_at: startedAt, last_activity_at: startedAt }] as T[];
      }
      if (sql.startsWith("select id from profile where telegram_user_id")) {
        assertEquals(args, ["456"]);
        return [{ id: "profile" }] as T[];
      }
      assertEquals(args, ["person", false]);
      if (sql.startsWith("select c.id,c.role,p.id as premises_id")) return [connection] as T[];
      if (sql.startsWith("select p.id as premises_id")) return [room] as T[];
      if (["from registration r", "from connection c", "from invite i"].some(fragment => sql.includes(fragment))) {
        return [];
      }
      return await super.query(sql, args);
    }
  }
  const deps = {
    db: new ResidentDb(),
    admin: residentAdmin(),
    assistant: new MemoryAssistantRepo(),
    audit: new MemoryAuditRepo(),
    jwtKeys: [],
    cabinetOrigin: origin,
  };
  const get = (path: string) => handle(
    new Request(origin + "/functions/v1/resident-telegram/v1/resident/" + path, {
      headers: { origin, authorization: "Bearer " + token },
    }),
    (name) => name === "RESIDENT_WEB_ORIGIN" ? origin : undefined,
    () => Promise.resolve(deps),
  );

  await t.step("GET /v1/resident/premises возвращает помещения и анкеты", async () => {
    const response = await get("premises");
    assertEquals(response.status, 200);
    assertEquals(await response.json(), { premises: [connection], applications: [] });
  });
  await t.step("GET /v1/resident/premises/accesses возвращает доступы и приглашения", async () => {
    const response = await get("premises/accesses");
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      rooms: [room], connections: [], invitations: [], candidates: [], reviews: [],
    });
  });
});

Deno.test("Mini App жителя открывает форму помещения и приглашение из проверенного запуска", async () => {
  class Sessions extends MemoryDb {
    override query<T>(sql: string): Promise<T[]> {
      assert(sql.startsWith("insert into resident_telegram_session"));
      return Promise.resolve([{ id: "session" }] as T[]);
    }
  }
  const deps = {
    db: new Sessions(), admin: new MemoryAdminRepo(), assistant: new MemoryAssistantRepo(),
    audit: new MemoryAuditRepo(), jwtKeys: [], cabinetOrigin: origin, residentBotUsername: "example_resident_bot",
  };
  const values: Record<string, string> = {
    TELEGRAM_BOT_TOKEN: bot, RESIDENT_TELEGRAM_SESSION_SECRET: "f".repeat(64),
  };
  const open = (initData: string) => handle(
    new Request(origin + "/functions/v1/resident-telegram/v1/session", {
      method: "POST", body: JSON.stringify({ init_data: initData, exchange_nonce: "a".repeat(64) }),
    }), name => values[name], () => Promise.resolve(deps),
  );
  const premises = await open(signedLaunch("add-premises"));
  assertEquals(premises.status, 201);
  const premisesBody = await premises.json();
  assertEquals(premisesBody.route, "#premises/add");
  assertEquals(premisesBody.invitation_link, undefined);

  const invitation = "invite_" + "b".repeat(32);
  const response = await open(signedLaunch(invitation));
  assertEquals(response.status, 201);
  const body = await response.json();
  assertEquals(body.route, "#accept-invite");
  assertEquals(body.invitation_link, "https://t.me/example_resident_bot?startapp=" + invitation);

  const invalid = await open(signedLaunch("invite_invalid"));
  const invalidBody = await invalid.json();
  assertEquals(invalidBody.route, "#/");
  assertEquals(invalidBody.invitation_link, undefined);
  const tampered = new URLSearchParams(signedLaunch());
  tampered.set("start_param", invitation);
  assertEquals((await open(tampered.toString())).status, 401);
});
