// Сценарные тесты конвейера VS-1 (план, Task 5): вход/отзыв/эмуляция
// (AUTH-01, ROL-04, AUTH-06), NO_PROFILE, PDP-отказы в журнал (AUD-01),
// эмулированное чтение журнала с реальным актором и персоной (критерий среза),
// CORS/no-store. БД — in-memory фейки ядра.

import { assertEquals, assertExists } from "@std/assert";

import { buildJwtKeys } from "../../core/src/auth/jwt.ts";
import { createTestJwtKeyPair } from "../../core/src/testing/sign-jwt.ts";
import { MemoryAdminRepo, MemoryAuditRepo, MemoryDb } from "../../core/src/testing/memory.ts";
import { MemoryAssistantRepo } from "../../core/src/testing/assistant.ts";
import { B1, B2, makeTestActor } from "../../core/src/testing/actors.ts";
import { buildActor } from "../../core/src/pdp/actor.ts";
import type { Actor } from "../../core/src/pdp/types.ts";
import type { PersonRecord, ProfileRecord } from "../../core/src/domains/admin/port.ts";
import { revokeAssignment } from "../../core/src/domains/admin/service.ts";
import { handle, handleWithDeps, type ApiDeps } from "./index.ts";
import { matchRoute } from "./handlers.ts";

const T0 = "2026-10-16T10:00:00.000Z";

// Ключи подписи и их JWKS — один раз на модуль (top-level await в Deno).
const PRIMARY = await createTestJwtKeyPair("test-key-1");
const FOREIGN = await createTestJwtKeyPair("foreign-key");
const JWT_KEYS = await buildJwtKeys(PRIMARY.jwksJson());

/** Свежая активность: сеансы фикстур живы относительно реального времени. */
const NOW_ISO = () => new Date().toISOString();

/**
 * MemoryDb с SQL идемпотентности: privileged-сервисы assistant пишут в
 * idempotency_key (образец admin/staff.test.ts).
 */
class AssistantApiTestDb extends MemoryDb {
  keys = new Map<string, { request_hash: string; response: unknown }>();
  override async query<T>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> {
    if (sql.startsWith("insert into outbox(")) {
      return await super.query(sql, params);
    }
    if (sql.startsWith("select request_hash,response")) {
      return (this.keys.has(String(params[0]))
        ? [this.keys.get(String(params[0]))]
        : []) as T[];
    }
    if (sql.startsWith("insert into idempotency_key")) {
      this.keys.set(String(params[0]), {
        request_hash: String(params[2]),
        response: params[3],
      });
    }
    return [];
  }
}

function makeDeps(): {
  deps: ApiDeps;
  admin: MemoryAdminRepo;
  audit: MemoryAuditRepo;
  assistant: MemoryAssistantRepo;
} {
  const admin = new MemoryAdminRepo();
  const audit = new MemoryAuditRepo();
  const assistant = new MemoryAssistantRepo();
  const deps: ApiDeps = {
    jwtKeys: JWT_KEYS,
    cabinetOrigin: undefined,
    db: new AssistantApiTestDb(),
    admin,
    audit,
    assistant,
    assistantSecret: "test-assistant-secret",
    keySecret: undefined,
  };
  return { deps, admin, audit, assistant };
}

function seedIdentity(
  admin: MemoryAdminRepo,
  input: {
    sub: string;
    sessionId: string;
    personId: string;
    profileId: string;
    actor: Actor;
    isTest?: boolean;
  },
): void {
  const person: PersonRecord = {
    id: input.personId,
    fullName: input.actor.person.fullName,
    phoneE164: "+79990000000",
    status: "active",
    isTest: input.isTest ?? false,
    comment: null,
  };
  const profile: ProfileRecord = {
    id: input.profileId,
    personId: input.personId,
    telegramUserId: "100",
    supabaseUserId: input.sub,
    language: "ru",
    isTest: input.isTest ?? false,
    archivedAt: null,
  };
  admin.persons.set(person.id, person);
  admin.profiles.set(profile.id, profile);
  // Назначения из Actor переносятся в фейк как активные строки.
  for (const assignment of input.actor.assignments) {
    const record = {
      ...assignment,
      personId: input.personId,
      personFullName: person.fullName,
      validFrom: null,
      validUntil: null,
      assignedBy: null,
      revokedBy: null,
      createdAt: T0,
      status: "active" as const,
      scopeBuildingIds: [...(assignment.scopeBuildingIds ?? [])],
    };
    admin.assignments.set(assignment.id, record);
    // Область фейк хранит отдельно (как staff_scope в БД).
    admin.scopes.set(assignment.id, [...(assignment.scopeBuildingIds ?? [])]);
  }
  admin.sessions.set(input.sessionId, {
    id: input.sessionId,
    profileId: input.profileId,
    startedAt: NOW_ISO(),
    lastActivityAt: NOW_ISO(),
    lastActivityKind: "start",
    revokedAt: null,
    revokedReason: null,
  });
}

function token(input: {
  sub: string;
  sessionId: string;
  /** true — подписать чужим ключом (не из JWKS deps). */
  foreign?: boolean;
  exp?: number;
}): Promise<string> {
  return (input.foreign ?? false ? FOREIGN : PRIMARY).sign(
    { sub: input.sub, session_id: input.sessionId, exp: input.exp ?? 4102444800 },
  );
}

interface CallOptions {
  token?: string;
  body?: Record<string, unknown>;
  origin?: string;
  method?: string;
  /** Дополнительные заголовки (idempotency-key, x-assistant-secret). */
  headers?: Record<string, string>;
}

function call(
  deps: ApiDeps,
  path: string,
  options: CallOptions = {},
): Promise<Response> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`;
  if (options.origin !== undefined) headers["origin"] = options.origin;
  Object.assign(headers, options.headers ?? {});
  const request = new Request(`https://example.functions${path}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : {
      body: JSON.stringify(options.body),
      headers: { ...headers, "content-type": "application/json" },
    }),
  });
  return handleWithDeps(request, deps);
}

// ── Аутентификация (AUTH-01, NO_PROFILE) ───────────────────────────────────

Deno.test("GET /v1/meta/health — 200 без аутентификации", async () => {
  const { deps } = makeDeps();
  const response = await handleWithDeps(
    new Request("https://example.functions/v1/meta/health"),
    deps,
  );
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.status, "ok");
});

Deno.test("без токена — 401 UNAUTHENTICATED в формате LLD-03 §1.1", async () => {
  const { deps } = makeDeps();
  const response = await call(deps, "/v1/meta/me");
  assertEquals(response.status, 401);
  const body = await response.json();
  assertEquals(body.error.code, "UNAUTHENTICATED");
  assertEquals(typeof body.error.trace_id, "string");
});

Deno.test("поддельная подпись токена — 401 UNAUTHENTICATED", async () => {
  const { deps } = makeDeps();
  const forged = await token({ sub: "00000000-0000-0000-0000-000000000001", sessionId: "s1", foreign: true });
  const response = await call(deps, "/v1/meta/me", { token: forged });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "UNAUTHENTICATED");
});

Deno.test("истёкший токен — 401 UNAUTHENTICATED", async () => {
  const { deps } = makeDeps();
  const expired = await token({ sub: "00000000-0000-0000-0000-000000000001", sessionId: "s1", exp: 1000 });
  const response = await call(deps, "/v1/meta/me", { token: expired });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "UNAUTHENTICATED");
});

Deno.test("токен без session_id — 401 UNAUTHENTICATED", async () => {
  const { deps } = makeDeps();
  const noSession = await PRIMARY.sign({ sub: "00000000-0000-0000-0000-000000000001" });
  const response = await call(deps, "/v1/meta/me", { token: noSession });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "UNAUTHENTICATED");
});

Deno.test("неизвестный sub — 401 NO_PROFILE: вход не выдаёт роль", async () => {
  const { deps } = makeDeps();
  const unknown = await token({ sub: "00000000-0000-0000-0000-000000000099", sessionId: "s1" });
  const response = await call(deps, "/v1/meta/me", { token: unknown });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "NO_PROFILE");
});

// ── meta/me ────────────────────────────────────────────────────────────────

Deno.test("meta/me председателя — роли, null-область (весь ОСИ), пределы сеанса", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const response = await call(deps, "/v1/meta/me", { token: jwt });
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assertEquals(body.person.id, "p-chair");
  assertEquals(body.assignments[0].role, "chairman");
  assertEquals(body.assignments[0].scope_building_ids, null);
  assertEquals(body.session.total_limit_seconds, 43200);
  assertEquals(body.session.idle_limit_seconds, 1800);
  assertEquals(body.emulation, null);
});

Deno.test("meta/me сотрудника без назначений — 200, ролей нет (вход не выдаёт роль)", async () => {
  const { deps, admin } = makeDeps();
  const bare = buildActor(
    { id: "p-bare", fullName: "Без Роли", status: "active", isTest: false },
    { id: "prof-bare", personId: "p-bare", language: "ru", isTest: false },
    [],
    new Date(),
  );
  seedIdentity(admin, { sub: "sub-bare", sessionId: "s-bare", personId: "p-bare", profileId: "prof-bare", actor: bare });
  const jwt = await token({ sub: "sub-bare", sessionId: "s-bare" });

  const response = await call(deps, "/v1/meta/me", { token: jwt });
  assertEquals(response.status, 200);
  assertEquals((await response.json()).assignments, []);
});

// ── Сеанс AUTH-06 ──────────────────────────────────────────────────────────

Deno.test("пределы сеанса: бездействие более 30 минут — 401 SESSION_EXPIRED", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-old", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  const stale = new Date(Date.now() - 31 * 60 * 1000).toISOString();
  admin.sessions.set("s-old", {
    id: "s-old",
    profileId: "prof-chair",
    startedAt: stale,
    lastActivityAt: stale,
    lastActivityKind: "start",
    revokedAt: null,
  });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-old" });

  const response = await call(deps, "/v1/meta/session", { method: "POST", token: jwt });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "SESSION_EXPIRED");
  assertEquals(admin.sessions.get("s-old")?.lastActivityAt, stale);
});

Deno.test("пределы сеанса: 12 часов от старта — 401 SESSION_EXPIRED даже при активности", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-long", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  admin.sessions.set("s-long", {
    id: "s-long",
    profileId: "prof-chair",
    startedAt: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    lastActivityAt: NOW_ISO(),
    lastActivityKind: "start",
    revokedAt: null,
  });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-long" });

  const response = await call(deps, "/v1/meta/me", { token: jwt });
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "SESSION_EXPIRED");
});

Deno.test("автообновление кабинета не продлевает сеанс, явное действие продлевает", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const recent = new Date(Date.now() - 25 * 60 * 1000).toISOString();
  admin.sessions.get("s-chair")!.lastActivityAt = recent;
  for (const path of ["/v1/meta/me", "/v1/meta/session", "/v1/staff", "/v1/audit"]) {
    assertEquals((await call(deps, path, { token: jwt })).status, 200);
    assertEquals(admin.sessions.get("s-chair")?.lastActivityAt, recent);
  }

  assertEquals((await call(deps, "/v1/meta/session", { method: "POST", token: jwt })).status, 200);
  assertEquals(admin.sessions.get("s-chair")?.lastActivityKind, "interaction");
  assertEquals(admin.sessions.get("s-chair")!.lastActivityAt > recent, true);
  const expired = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  admin.sessions.get("s-chair")!.lastActivityAt = expired;
  assertEquals((await call(deps, "/v1/staff", { token: jwt })).status, 401);
  assertEquals(admin.sessions.get("s-chair")?.lastActivityAt, expired);
});

// ── Отзыв полномочий (ROL-04) ──────────────────────────────────────────────

Deno.test("ROL-04: отзыв роли отзывает сеанс — следующий запрос из открытого сеанса не проходит", async () => {
  const { deps, admin, audit } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  const executor = makeTestActor("executor", [B1], { personId: "p-exec" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  seedIdentity(admin, { sub: "sub-exec", sessionId: "s-exec", personId: "p-exec", profileId: "prof-exec", actor: executor });
  const execJwt = await token({ sub: "sub-exec", sessionId: "s-exec" });

  // До отзыва деловой запрос проходит.
  const before = await call(deps, "/v1/audit", { token: execJwt });
  assertEquals(before.status, 403); // роли нет — отказ PDP, но сеанс жив

  const assignmentId = executor.assignments[0]!.id;
  await revokeAssignment(
    { admin: admin, audit: audit, tx: deps.db },
    chairman,
    assignmentId,
    "Отзыв в тесте",
    new Date(),
  );

  const after = await call(deps, "/v1/meta/me", { token: execJwt });
  assertEquals(after.status, 401);
  assertEquals((await after.json()).error.code, "SESSION_EXPIRED");
  assertExists(admin.sessions.get("s-exec")?.revokedAt);
});

// ── PDP-отказы в журнал (AUD-01) ───────────────────────────────────────────

Deno.test("отказ PDP — 403 и запись в журнале с причиной", async () => {
  const { deps, admin, audit } = makeDeps();
  const executor = makeTestActor("executor", [B1], { personId: "p-exec" });
  seedIdentity(admin, { sub: "sub-exec", sessionId: "s-exec", personId: "p-exec", profileId: "prof-exec", actor: executor });
  const jwt = await token({ sub: "sub-exec", sessionId: "s-exec" });

  const response = await call(deps, "/v1/admin/assignments", { token: jwt });
  assertEquals(response.status, 403);
  const body = await response.json();
  assertEquals(body.error.code, "FORBIDDEN");

  const entry = audit.entries[0]!;
  assertEquals(entry.action, "admin.assignment.list");
  assertEquals(entry.entityType, "access");
  assertEquals(entry.reason, "Требуется роль: chairman, administrator");
  assertEquals(entry.actorPersonId, "p-exec");
});

Deno.test("неизвестный маршрут с валидным токеном — 404 NOT_FOUND", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const response = await call(deps, "/v1/unknown-resource", { token: jwt });
  assertEquals(response.status, 404);
  assertEquals((await response.json()).error.code, "NOT_FOUND");
});

Deno.test("удаление объектов реестра доступно через API, маршруты эмуляции отключены", () => {
  const building = matchRoute("DELETE", "/v1/registry/buildings/11111111-1111-1111-1111-111111111111");
  assertEquals(building?.route.action, "registry.write");
  assertEquals(building?.route.evaluateAs, "effective");
  const premises = matchRoute("DELETE", "/v1/registry/premises/11111111-1111-1111-1111-111111111111");
  assertEquals(premises?.route.action, "registry.write");
  assertEquals(matchRoute("POST", "/v1/emulation/sessions"), null);
  assertEquals(matchRoute("POST", "/v1/emulation/simulate"), null);
  // Лица и связи удалению не подлежат — маршрута нет.
  assertEquals(matchRoute("DELETE", "/v1/registry/persons/x"), null);
  assertEquals(matchRoute("DELETE", "/v1/registry/connections/x"), null);
});

// ── Назначения (ROL-02) ────────────────────────────────────────────────────

Deno.test("председатель создаёт назначение — 201, запись в журнале", async () => {
  const { deps, admin, audit } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  admin.persons.set("p-new", {
    id: "p-new",
    fullName: "Новый Исполнитель",
    phoneE164: "+79990000001",
    status: "active",
    isTest: false,
    comment: null,
  });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const response = await call(deps, "/v1/admin/assignments", {
    token: jwt,
    method: "POST",
    body: { person_id: "p-new", role: "executor", scope_building_ids: [B1] },
  });
  assertEquals(response.status, 201);
  const body = await response.json();
  assertEquals(body.assignment.role, "executor");
  assertEquals(body.assignment.scope_building_ids, [B1]);
  assertEquals(audit.entries[0]?.action, "admin.assignment.create");
});

Deno.test("администратор выдаёт спецправа — 403 (ROL-02b: только председатель)", async () => {
  const { deps, admin } = makeDeps();
  const administrator = makeTestActor("administrator", [B1, B2], { personId: "p-admin" });
  seedIdentity(admin, { sub: "sub-admin", sessionId: "s-admin", personId: "p-admin", profileId: "prof-admin", actor: administrator });
  admin.persons.set("p-new", {
    id: "p-new",
    fullName: "Кому Права",
    phoneE164: "+79990000002",
    status: "active",
    isTest: false,
    comment: null,
  });
  const jwt = await token({ sub: "sub-admin", sessionId: "s-admin" });

  const response = await call(deps, "/v1/admin/assignments", {
    token: jwt,
    method: "POST",
    body: { person_id: "p-new", role: "executor", financial_rights: true, scope_building_ids: [B1] },
  });
  assertEquals(response.status, 403);
  assertEquals((await response.json()).error.code, "FORBIDDEN");
});

// ── Эмуляция (HLD 10.8) — критерий среза ───────────────────────────────────

Deno.test("preflight OPTIONS без CABINET_ORIGIN разрешает localhost", async () => {
  const { deps } = makeDeps();
  for (const [origin, allowed] of [
    ["http://localhost:5173", true],
    ["https://wails.localhost", false],
  ] as const) {
    const response = await handleWithDeps(
      new Request("https://example.functions/v1/meta/me", { method: "OPTIONS", headers: { origin } }),
      deps,
    );
    assertEquals(response.status, 204);
    assertEquals(response.headers.get("access-control-allow-origin"), allowed ? origin : null);
  }
});

Deno.test("облачный API разрешает точные origin клиентских приложений вместе с кабинетом", async () => {
  const { deps } = makeDeps();
  const origins = ["https://osi-admin.pages.dev", "wails://localhost", "http://localhost:5173", "http://localhost:5174", "http://localhost:5188"];
  const cabinetOrigin = origins.join(",");
  for (const origin of [...origins, "http://localhost:5175", "https://wails.localhost"]) {
    const response = await handleWithDeps(
      new Request("https://example.functions/v1/meta/me", { method: "OPTIONS", headers: { origin } }),
      { ...deps, cabinetOrigin },
    );
    assertEquals(response.headers.get("access-control-allow-origin"), origins.includes(origin) ? origin : null);
  }
});

Deno.test("чужой origin — без CORS-заголовков; не-браузерный запрос работает", async () => {
  const { deps, admin } = makeDeps();
  const chairman = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: "p-chair", profileId: "prof-chair", actor: chairman });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const foreign = await call(deps, "/v1/meta/me", { token: jwt, origin: "https://evil.example" });
  assertEquals(foreign.headers.get("access-control-allow-origin"), null);
  assertEquals(foreign.status, 200);

  const noOrigin = await call(deps, "/v1/meta/me", { token: jwt });
  assertEquals(noOrigin.headers.get("access-control-allow-origin"), null);
  assertEquals(noOrigin.status, 200);
});

Deno.test("VS-0: запрос без токена и без env — 401 (env читается после проверки заголовка)", async () => {
  const response = await handle(
    new Request("https://example.functions/v1/requests"),
    () => undefined,
  );
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "UNAUTHENTICATED");
});

Deno.test("VS-2: заместитель без права экспорта блокируется PDP и журналируется", async () => {
  const {deps,admin,audit}=makeDeps();
  const actor=makeTestActor("deputy",[B1],{personId:"p-registry"});
  seedIdentity(admin,{sub:"sub-registry",sessionId:"s-registry",personId:actor.person.id,profileId:actor.profile.id,actor});
  const jwt=await token({sub:"sub-registry",sessionId:"s-registry"});
  const response=await call(deps,"/v1/registry/export",{token:jwt,method:"POST",body:{}});
  assertEquals(response.status,403);
  assertEquals((await response.json()).error.code,"FORBIDDEN");
  assertEquals(audit.entries.some(e=>e.action==="registry.export"),true);
});
Deno.test("VS-2: роли жителя недостаточно для чтения персонального реестра",async()=>{
  const {deps,admin}=makeDeps();
  const actor=buildActor({id:"resident",fullName:"Житель",status:"active",isTest:false},{id:"resident-profile",personId:"resident",language:"ru",isTest:false},[],new Date());
  seedIdentity(admin,{sub:"sub-resident",sessionId:"s-resident",personId:actor.person.id,profileId:actor.profile.id,actor});
  const response=await call(deps,"/v1/registry/persons",{token:await token({sub:"sub-resident",sessionId:"s-resident"})});
  assertEquals(response.status,403);
});

Deno.test("VS-3: общий rate limit возвращает 429 до выполнения обработчика",async()=>{
 const {deps,admin}=makeDeps();
 const actor=makeTestActor("chairman",[],{personId:"p-chair"});
 seedIdentity(admin,{sub:"sub-chair",sessionId:"s-chair",personId:"p-chair",profileId:"prof-chair",actor});
 const {ApiError}=await import("../../core/src/errors/api.ts");
 deps.rateLimit=profileId=>{assertEquals(profileId,"prof-chair");return Promise.reject(new ApiError("RATE_LIMITED"));};
 const jwt=await token({sub:"sub-chair",sessionId:"s-chair"});
 const response=await call(deps,"/v1/requests",{token:jwt});
 assertEquals(response.status,429);assertEquals((await response.json()).error.code,"RATE_LIMITED");
});

Deno.test("VS-5: расписание требует полномочий, даты с часовым поясом и существующей области",async()=>{
 const {deps,admin}=makeDeps();
 const actor=makeTestActor("administrator",[B1],{personId:"p-schedule"});
 seedIdentity(admin,{sub:"sub-schedule",sessionId:"s-schedule",personId:actor.person.id,profileId:actor.profile.id,actor});
 const jwt=await token({sub:"sub-schedule",sessionId:"s-schedule"});
 const path="/v1/job-templates/11111111-1111-1111-1111-111111111111/schedule";
 const unauthenticated=await call(deps,path,{});
 assertEquals(unauthenticated.status,401);
 const invalid=await call(deps,path,{token:jwt,method:"POST",body:{enabled:true,next_run_at:"2026-10-18T08:00:00",interval_hours:24,due_hours:8}});
 assertEquals(invalid.status,400);
 assertEquals((await invalid.json()).error.code,"VALIDATION_FAILED");
 const originalQuery=deps.db.query.bind(deps.db);
 deps.db.query=(sql,params)=>sql.includes("from job_template") ? Promise.resolve([]) : originalQuery(sql,params);
 const missing=await call(deps,path,{token:jwt});
 assertEquals(missing.status,403);
});

Deno.test("VS-5 TIM-02: API раскрывает исходные условия и запрещает подмену действия",async()=>{
 const {deps,admin}=makeDeps();
 const actor=makeTestActor("chairman",[],{personId:"p-rules"});
 seedIdentity(admin,{sub:"sub-rules",sessionId:"s-rules",personId:actor.person.id,profileId:actor.profile.id,actor});
 const jwt=await token({sub:"sub-rules",sessionId:"s-rules"});
 const originalQuery=deps.db.query.bind(deps.db);
 deps.db.query=<T>(sql:string,params?:readonly unknown[])=>sql.includes("from time_rule r left join time_rule_version") ? Promise.resolve([{key:"author_reminder",params:{hours:48,clock:"calendar"}}] as T[]) : originalQuery<T>(sql,params);
 const view=await call(deps,"/v1/registry/time-rules",{token:jwt});
 assertEquals(view.status,200);
 const row=(await view.json()).items[0];
 assertEquals(row.contract.action,"request.remind_author");
 assertEquals(row.contract_legacy,true);
 const invalid=await call(deps,"/v1/registry/time-rules/author_reminder",{token:jwt,method:"POST",body:{params:{hours:48,clock:"calendar",action:"request.close"},reason:"Подмена"}});
 assertEquals(invalid.status,400);
 assertEquals((await invalid.json()).error.code,"VALIDATION_FAILED");
});

Deno.test("ROL-02f: профиль разделяет назначенную роль и унаследованные возможности", async()=>{
  const {deps,admin}=makeDeps();
  const actor=makeTestActor("administrator",[B1],{personId:"p-hierarchy"});
  seedIdentity(admin,{sub:"sub-hierarchy",sessionId:"s-hierarchy",personId:actor.person.id,profileId:actor.profile.id,actor});
  const response=await call(deps,"/v1/meta/me",{token:await token({sub:"sub-hierarchy",sessionId:"s-hierarchy"})});
  assertEquals(response.status,200);
  const body=await response.json();
  assertEquals(body.assigned_roles,["administrator"]);
  assertEquals(body.effective_roles.includes("finance"),true);
  assertEquals(body.effective_roles.includes("tech_admin"),false);
  assertEquals(body.assignments.map((a:{role:string})=>a.role),["administrator"]);
});

Deno.test("управление анкетой использует отдельный privileged PDP-маршрут", () => {
  const route = matchRoute("POST", "/v1/registrations/11111111-1111-1111-1111-111111111111/manage");
  assertEquals(route?.route.action, "registration.manage");
  assertEquals(route?.route.evaluateAs, "effective");
  assertEquals(route?.params.id, "11111111-1111-1111-1111-111111111111");
});

Deno.test("журнал регистраций — отдельный GET-маршрут с правом списка анкет", () => {
  const route = matchRoute("GET", "/v1/registrations/journal");
  assertEquals(route?.route.action, "registration.review");
  assertEquals(route?.route.evaluateAs, "effective");
  assertEquals(route?.params, {});
});

// ── ADR-021: эндпоинты assistant (план S0.3) ─────────────────────────────

const ASSISTANT_KEY_SECRET_BASE64 = (() => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
})();

Deno.test("assistant: председатель задаёт токен — PUT 200, маска, без значения токена", async () => {
  const { deps, admin } = makeDeps();
  const chair = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: chair.person.id, profileId: chair.profile.id, actor: chair });
  deps.keySecret = ASSISTANT_KEY_SECRET_BASE64;
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const put = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: { api_key: "sk-secret-provider-value-4321", expected_version: 1, reason: "первичный токен" },
    headers: { "idempotency-key": "put-1" },
  });
  assertEquals(put.status, 200);
  const body = await put.json();
  assertEquals(body.settings.api_key_mask, "••••4321");
  // Контракт PUT = GET: сотрудники в ответе полным видом.
  assertEquals(Array.isArray(body.users), true);
  assertEquals(JSON.stringify(body).includes("sk-secret-provider-value-4321"), false);

  // Чтение: ключ представлен маской, не значением.
  const get = await call(deps, "/v1/assistant/settings", { token: jwt });
  assertEquals(get.status, 200);
  const view = await get.json();
  assertEquals(view.settings.api_key_mask, "••••4321");
  assertEquals(JSON.stringify(view).includes("sk-secret-provider-value-4321"), false);
});

Deno.test("assistant: PUT без Idempotency-Key или без причины — 400", async () => {
  const { deps, admin } = makeDeps();
  const chair = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: chair.person.id, profileId: chair.profile.id, actor: chair });
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  const noKey = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: { model_id: "m", expected_version: 1, reason: "r" },
  });
  assertEquals(noKey.status, 400);
  const noReason = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: { model_id: "m", expected_version: 1 },
    headers: { "idempotency-key": "k" },
  });
  assertEquals(noReason.status, 400);
});

Deno.test("assistant: администратор не правит настройки — 403", async () => {
  const { deps, admin } = makeDeps();
  const administrator = makeTestActor("administrator", [], { personId: "p-admin" });
  seedIdentity(admin, { sub: "sub-admin", sessionId: "s-admin", personId: administrator.person.id, profileId: administrator.profile.id, actor: administrator });
  const jwt = await token({ sub: "sub-admin", sessionId: "s-admin" });
  const response = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: { model_id: "m", expected_version: 1, reason: "r" },
    headers: { "idempotency-key": "k" },
  });
  assertEquals(response.status, 403);
});

async function enabledAssistant() {
  const { deps, admin, audit } = makeDeps();
  deps.assistantSecret = "ef".repeat(32);
  const chair = makeTestActor("chairman", [], { personId: "p-chair" });
  seedIdentity(admin, { sub: "sub-chair", sessionId: "s-chair", personId: chair.person.id, profileId: chair.profile.id, actor: chair });
  deps.keySecret = ASSISTANT_KEY_SECRET_BASE64;
  const jwt = await token({ sub: "sub-chair", sessionId: "s-chair" });

  // Токен и включение себя одним PUT.
  const put = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: {
      api_key: "sk-e2e-token-1111",
      expected_version: 1,
      users: [{ profile_id: chair.profile.id, enabled: true, daily_token_limit: 1000, monthly_token_limit: 10000, expected_version: null }],
      reason: "включение пилота",
    },
    headers: { "idempotency-key": "e2e-1" },
  });
  assertEquals(put.status, 200);

  // settings/me: enabled + лимиты.
  const me = await call(deps, "/v1/assistant/settings/me", { token: jwt });
  assertEquals(me.status, 200);
  assertEquals((await me.json()).enabled, true);

  return { deps, audit, jwt, chair, admin };
}

const runtimePath = "/v1/assistant/runtime-token";
const workerSecret = "ab".repeat(32);
const workerHeaders = { "x-assistant-runtime-secret": workerSecret };

Deno.test("assistant: даже включённый председатель без подтверждения Worker не получает ключ", async () => {
  const { deps, jwt, audit } = await enabledAssistant();
  deps.assistantRuntimeSecret = workerSecret;
  const rejected: Record<string, string>[] = [
    {},
    { "x-assistant-secret": deps.assistantSecret! },
    { "x-assistant-runtime-secret": "cd".repeat(32) },
    { "x-assistant-runtime-secret": deps.assistantSecret! },
    { "x-assistant-runtime-secret": "short" },
  ];
  for (const headers of rejected) {
    const response = await call(deps, runtimePath, { method: "POST", token: jwt, headers });
    assertEquals(response.status, 403);
    assertEquals((await response.json()).error.code, "FORBIDDEN");
  }
  assertEquals(audit.entries.some((e) => e.action === "assistant.runtime_token.issued"), false);
});

Deno.test("assistant: отсутствие или неверная настройка секрета Worker закрывает выдачу", async () => {
  const { deps, jwt, audit } = await enabledAssistant();
  for (const secret of [undefined, "", "short", "z".repeat(64), deps.assistantSecret]) {
    deps.assistantRuntimeSecret = secret;
    const headers = { "x-assistant-runtime-secret": secret ?? workerSecret };
    const response = await call(deps, runtimePath, { method: "POST", token: jwt, headers });
    assertEquals(response.status, 403);
  }
  assertEquals(audit.entries.some((e) => e.action === "assistant.runtime_token.issued"), false);
});

Deno.test("assistant: секрет Worker не заменяет JWT и действующие права сотрудника", async () => {
  const { deps, admin, jwt } = await enabledAssistant();
  deps.assistantRuntimeSecret = workerSecret;
  const request = { method: "POST", headers: workerHeaders };
  assertEquals((await call(deps, runtimePath, request)).status, 401);
  admin.assignments.clear();
  assertEquals((await call(deps, runtimePath, { ...request, token: jwt })).status, 403);
});

Deno.test("assistant: Worker получает ключ с аудитом, выключение блокирует следующую выдачу", async () => {
  const { deps, jwt, chair, audit } = await enabledAssistant();
  deps.assistantRuntimeSecret = workerSecret;
  const request = { method: "POST", token: jwt, headers: workerHeaders };
  const runtime = await call(deps, runtimePath, request);
  assertEquals(runtime.status, 200);
  assertEquals(runtime.headers.get("cache-control"), "no-store");
  const runtimeBody = await runtime.json();
  assertEquals(runtimeBody.api_key, "sk-e2e-token-1111");
  assertEquals(runtimeBody.model_id, "deepseek-chat");
  assertEquals(audit.entries.filter((e) => e.action === "assistant.runtime_token.issued").length, 1);
  assertEquals(JSON.stringify(audit.entries).includes(workerSecret), false);
  assertEquals(JSON.stringify(audit.entries).includes(runtimeBody.api_key), false);

  // Выключение — runtime-token на следующем сообщении отклоняется.
  const off = await call(deps, "/v1/assistant/settings", {
    token: jwt,
    method: "PUT",
    body: {
      users: [{ profile_id: chair.profile.id, enabled: false, daily_token_limit: 1000, monthly_token_limit: 10000, expected_version: 1 }],
      reason: "отключение",
    },
    headers: { "idempotency-key": "e2e-2" },
  });
  assertEquals(off.status, 200);
  const denied = await call(deps, runtimePath, request);
  assertEquals(denied.status, 403);
  assertEquals((await denied.json()).error.code, "FORBIDDEN");
});

Deno.test("assistant: POST /v1/assistant/usage — секрет, идемпотентность, 401/403", async () => {
  const { deps, admin } = makeDeps();
  const actor = makeTestActor("administrator", [], { personId: "p-usage" });
  seedIdentity(admin, { sub: "sub-usage", sessionId: "s-usage", personId: actor.person.id, profileId: actor.profile.id, actor });

  const payload = { profile_id: actor.profile.id, operation_id: "op-1", prompt_tokens: 10, completion_tokens: 20 };
  // Без секрета — 401.
  const noSecret = await call(deps, "/v1/assistant/usage", { method: "POST", body: payload });
  assertEquals(noSecret.status, 401);
  // С секретом — accepted, 30 токенов; повтор с тем же operation_id не удваивает.
  const first = await call(deps, "/v1/assistant/usage", {
    method: "POST",
    body: payload,
    headers: { "x-assistant-secret": "test-assistant-secret" },
  });
  assertEquals(first.status, 200);
  assertEquals((await first.json()).day_tokens, 30);
  const repeat = await call(deps, "/v1/assistant/usage", {
    method: "POST",
    body: payload,
    headers: { "x-assistant-secret": "test-assistant-secret" },
  });
  assertEquals(repeat.status, 200);
  const repeatBody = await repeat.json();
  assertEquals(repeatBody.accepted, false);
  assertEquals(repeatBody.day_tokens, 30);
  // Чужой секрет — 401.
  const wrong = await call(deps, "/v1/assistant/usage", {
    method: "POST",
    body: payload,
    headers: { "x-assistant-secret": "wrong" },
  });
  assertEquals(wrong.status, 401);
  // Включённому сотруднику остаток виден через settings/me.
  const jwt = await token({ sub: "sub-usage", sessionId: "s-usage" });
  const me = await call(deps, "/v1/assistant/settings/me", { token: jwt });
  assertEquals(me.status, 200);
  assertEquals((await me.json()).day_used, 30);
});

Deno.test("assistant: GET /v1/assistant/usage — свой расход виден, чужой только chairman/tech_admin", async () => {
  const { deps, admin } = makeDeps();
  const staff = makeTestActor("administrator", [], { personId: "p-usage-staff" });
  const chair = makeTestActor("chairman", [], { personId: "p-usage-chair" });
  seedIdentity(admin, { sub: "sub-usage-staff", sessionId: "s-usage-staff", personId: staff.person.id, profileId: staff.profile.id, actor: staff });
  seedIdentity(admin, { sub: "sub-usage-chair", sessionId: "s-usage-chair", personId: chair.person.id, profileId: chair.profile.id, actor: chair });

  // Ledger: расход сотрудника (сервисный учёт от Worker).
  const posted = await call(deps, "/v1/assistant/usage", {
    method: "POST",
    body: { profile_id: staff.profile.id, operation_id: "op-u1", prompt_tokens: 10, completion_tokens: 20 },
    headers: { "x-assistant-secret": "test-assistant-secret" },
  });
  assertEquals(posted.status, 200);

  const staffJwt = await token({ sub: "sub-usage-staff", sessionId: "s-usage-staff" });
  const chairJwt = await token({ sub: "sub-usage-chair", sessionId: "s-usage-chair" });

  // Свой расход — включённому сотруднику (allowOwn).
  const own = await call(deps, "/v1/assistant/usage", { token: staffJwt });
  assertEquals(own.status, 200);
  assertEquals((await own.json()).day_used, 30);

  // Чужой расход обычному сотруднику — FORBIDDEN (тест PDP, S3.2).
  const foreign = await call(deps, `/v1/assistant/usage?profile_id=${chair.profile.id}`, { token: staffJwt });
  assertEquals(foreign.status, 403);
  assertEquals((await foreign.json()).error.code, "FORBIDDEN");

  // Чужой расход председателю — 200.
  const asChair = await call(deps, `/v1/assistant/usage?profile_id=${staff.profile.id}`, { token: chairJwt });
  assertEquals(asChair.status, 200);
  assertEquals((await asChair.json()).profile_id, staff.profile.id);

  // Без токена — 401.
  const anonymous = await call(deps, "/v1/assistant/usage");
  assertEquals(anonymous.status, 401);
});

Deno.test("assistant: GET /v1/assistant/usage/history — день/месяц, чужой только chairman/tech_admin", async () => {
  const { deps, admin } = makeDeps();
  const staff = makeTestActor("administrator", [], { personId: "p-hist-staff" });
  const chair = makeTestActor("chairman", [], { personId: "p-hist-chair" });
  seedIdentity(admin, { sub: "sub-hist-staff", sessionId: "s-hist-staff", personId: staff.person.id, profileId: staff.profile.id, actor: staff });
  seedIdentity(admin, { sub: "sub-hist-chair", sessionId: "s-hist-chair", personId: chair.person.id, profileId: chair.profile.id, actor: chair });

  const secret = { "x-assistant-secret": "test-assistant-secret" };
  const post = (operationId: string, prompt: number, completion: number) =>
    call(deps, "/v1/assistant/usage", {
      method: "POST",
      body: { profile_id: staff.profile.id, operation_id: operationId, prompt_tokens: prompt, completion_tokens: completion },
      headers: secret,
    });
  assertEquals((await post("op-h1", 10, 20)).status, 200);
  assertEquals((await post("op-h2", 5, 7)).status, 200);

  const staffJwt = await token({ sub: "sub-hist-staff", sessionId: "s-hist-staff" });
  const chairJwt = await token({ sub: "sub-hist-chair", sessionId: "s-hist-chair" });

  // Своя история по дням: обе записи одного дня, свежие первыми.
  const ownDay = await call(deps, "/v1/assistant/usage/history", { token: staffJwt });
  assertEquals(ownDay.status, 200);
  const dayBody = await ownDay.json();
  assertEquals(dayBody.profile_id, staff.profile.id);
  assertEquals(dayBody.granularity, "day");
  assertEquals(dayBody.rows.length, 1);
  assertEquals(dayBody.rows[0].prompt_tokens, 15);
  assertEquals(dayBody.rows[0].completion_tokens, 27);
  assertEquals(dayBody.rows[0].total_tokens, 42);

  // Чужая история обычному сотруднику — FORBIDDEN (тест PDP, S3.2).
  const foreign = await call(deps, `/v1/assistant/usage/history?profile_id=${chair.profile.id}`, { token: staffJwt });
  assertEquals(foreign.status, 403);
  assertEquals((await foreign.json()).error.code, "FORBIDDEN");

  // Председатель читает чужую историю по месяцам; неизвестный разрез — день.
  const month = await call(deps, `/v1/assistant/usage/history?profile_id=${staff.profile.id}&granularity=month`, { token: chairJwt });
  assertEquals(month.status, 200);
  const monthBody = await month.json();
  assertEquals(monthBody.granularity, "month");
  assertEquals(monthBody.rows.length, 1);
  assertEquals(monthBody.rows[0].total_tokens, 42);
  const fallback = await call(deps, `/v1/assistant/usage/history?profile_id=${staff.profile.id}&granularity=nonsense`, { token: chairJwt });
  assertEquals(fallback.status, 200);
  assertEquals((await fallback.json()).granularity, "day");
});

Deno.test("исполнитель не управляет чужой анкетой через прямой API", async () => {
  const { deps, admin } = makeDeps();
  const executor = makeTestActor("executor", [], { personId: "p-executor" });
  seedIdentity(admin, { sub: "sub-executor", sessionId: "s-executor", personId: "p-executor", profileId: "prof-executor", actor: executor });
  const jwt = await token({ sub: "sub-executor", sessionId: "s-executor" });
  const response = await call(deps, "/v1/registrations/11111111-1111-1111-1111-111111111111/manage", {
    token: jwt, method: "POST", body: { operation: "delete", expected_version: 1, reason: "Проверка отказа" },
  });
  assertEquals(response.status, 403);
  assertEquals((await response.json()).error.code, "FORBIDDEN");
});

Deno.test("регистрация жителя доступна до профиля только с проверенным сеансом Telegram", async () => {
  const { deps } = makeDeps();
  const sub = "00000000-0000-4000-8000-000000000001";
  const sessionId = "00000000-0000-4000-8000-000000000002";
  let activeIdentity = true;
  let telegramId: string | null = "123";
  let withdrawnAt: string | null = null;
  deps.residentRegistrationTerms = { version: "test-v1", ru: "Тестовый текст", kk: "Сынақ мәтіні" };
  deps.db = new class extends MemoryDb {
    override query<T>(sql: string): Promise<T[]> {
      if (sql.includes("from auth.identities")) return Promise.resolve(activeIdentity ? [{
        telegram_id: telegramId, started_at: NOW_ISO(), expires_at: null, revoked_before: withdrawnAt,
      }] as T[] : []);
      if (sql.includes("returning started_at")) return Promise.resolve([{
        started_at: NOW_ISO(), last_activity_at: NOW_ISO(), revoked_at: null,
      }] as T[]);
      if (sql.includes("returning count")) return Promise.resolve([{ count: 1 }] as T[]);
      return Promise.resolve([]);
    }
  }();
  const jwt = await token({ sub, sessionId });
  const path = "/v1/resident/registration";
  const response = await call(deps, path, { token: jwt });
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("cache-control"), "no-store");
  const status = await response.json();
  assertEquals(status.registration, null);
  assertEquals(status.access, false);
  assertEquals((await call(deps, "/v1/resident/requests", { token: jwt })).status, 401);
  assertEquals((await call(deps, path, { token: jwt, method: "PUT" })).status, 401);
  assertEquals((await call(deps, path, { token: jwt, method: "POST",
    body: { telegram_id: "999" } })).status, 400);
  const missingConsent = await call(deps, path, { token: jwt, method: "POST", body: {
    full_name: "Тестовый житель", phone_e164: "+77001234567", language: "ru",
  }});
  assertEquals(missingConsent.status, 400);
  const stale = await call(deps, path, { token: jwt, method: "POST", body: {
    full_name: "Тестовый житель", phone_e164: "+77001234567", language: "ru",
    consent: true, terms_version: "test-old",
  }});
  assertEquals(stale.status, 409);
  assertEquals((await stale.json()).error.code, "CONCURRENT_MODIFICATION");
  withdrawnAt = new Date(Date.now() + 10_000).toISOString();
  const revoked = await call(deps, path, { token: jwt });
  assertEquals(revoked.status, 401);
  assertEquals((await revoked.json()).error.code, "SESSION_EXPIRED");
  withdrawnAt = null;
  telegramId = null;
  const missingClaim = await call(deps, path, { token: jwt });
  assertEquals(missingClaim.status, 403);
  assertEquals((await missingClaim.json()).error.code, "TELEGRAM_ID_UNAVAILABLE");
  activeIdentity = false;
  assertEquals((await call(deps, path, { token: jwt })).status, 401);
});

Deno.test("Список помещений использует реальный профиль и его режим данных", async () => {
  const { deps, admin } = makeDeps();
  const sub = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const personId = crypto.randomUUID();
  seedIdentity(admin, { sub, sessionId, personId, profileId: crypto.randomUUID(), actor: makeTestActor("executor", []), isTest: true });
  let scopedReads = 0;
  deps.db = new class extends MemoryDb {
    override query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.includes("join premises p on")) {
        assertEquals(params, [personId, true]);
        scopedReads++;
      }
      return Promise.resolve([]);
    }
  }();
  const path = "/v1/resident/premises";
  assertEquals((await call(deps, path)).status, 401);
  const response = await call(deps, path, { token: await token({ sub, sessionId }) });
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("cache-control"), "no-store");
  assertEquals(await response.json(), { premises: [], applications: [] });
  assertEquals(scopedReads, 2);
});

Deno.test("UI-01: общее оформление читается сотрудниками и записывается с проверкой версии и аудитом", async () => {
  const { deps, admin, audit } = makeDeps();
  let appearance = { theme: "green", artwork: "evening", version: 1 };
  deps.db = new class extends MemoryDb {
    override async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("select theme, artwork, version from public.cabinet_appearance")) {
        return [appearance] as T[];
      }
      if (sql.startsWith("update public.cabinet_appearance")) {
        appearance = { theme: String(params[0]), artwork: String(params[1]), version: appearance.version + 1 };
        return [appearance] as T[];
      }
      return await super.query(sql, params);
    }
  }();

  async function signIn(role: "administrator" | "executor" | null, id: string, isTest = false) {
    const staff = makeTestActor(role ?? "executor", [], { personId: id });
    const actor = role ? staff : { ...staff, assignments: [] };
    const sub = `sub-${id}`;
    const sessionId = `session-${id}`;
    seedIdentity(admin, { sub, sessionId, personId: actor.person.id, profileId: actor.profile.id, actor, isTest });
    return await token({ sub, sessionId });
  }

  const manager = await signIn("administrator", "appearance-manager");
  const executor = await signIn("executor", "appearance-executor");
  const resident = await signIn(null, "appearance-resident");
  const testManager = await signIn("administrator", "appearance-test", true);
  const readPath = "/v1/meta/cabinet-appearance";
  const editPath = "/v1/settings/cabinet-appearance";
  const change = { method: "PUT", body: { theme: "neutral", artwork: "winter", expected_version: 1 } };
  assertEquals((await call(deps, readPath, { token: resident })).status, 403);
  assertEquals((await call(deps, editPath, { token: executor, ...change })).status, 403);
  assertEquals((await call(deps, editPath, { token: testManager, ...change })).status, 403);
  const activityBeforeRead = admin.sessions.get("session-appearance-executor")?.lastActivityAt;
  assertEquals(await (await call(deps, readPath, { token: executor })).json(), appearance);
  assertEquals((await call(deps, editPath, { token: manager, ...change, body: { ...change.body, artwork: "custom" } })).status, 400);

  assertEquals(admin.sessions.get("session-appearance-executor")?.lastActivityAt, activityBeforeRead);

  const updated = await call(deps, editPath, { token: manager, ...change });
  assertEquals(updated.status, 200);
  assertEquals(await updated.json(), { theme: "neutral", artwork: "winter", version: 2 });
  assertEquals((await call(deps, editPath, { token: manager, ...change })).status, 409);
  assertEquals(await (await call(deps, readPath, { token: executor })).json(), appearance);
  const changes = audit.entries.filter(entry => entry.action === "settings.cabinet_appearance.edit" &&
    entry.entityType === "cabinet_appearance");
  assertEquals(changes.length, 1);
  assertEquals(changes[0]?.before, { theme: "green", artwork: "evening", version: 1 });
  assertEquals(changes[0]?.after, appearance);
});

// Ошибки переходов должны дойти от доменного сервиса до клиента с исходным
// статусом и кодом. Незнакомый SQL, включая запись после отказа, роняет тест.
async function transitionFixture(role: "administrator" | "executor", query: (sql: string, person: string) => unknown[]) {
  const { deps, admin } = makeDeps();
  const actor = makeTestActor(role, [B1]);
  const sub = crypto.randomUUID(), sessionId = crypto.randomUUID();
  seedIdentity(admin, { sub, sessionId, actor, personId: actor.person.id, profileId: actor.profile.id });
  class TransitionDb extends MemoryDb {
    override query<T>(sql: string): Promise<T[]> {
      if (sql.includes("pg_advisory_xact_lock") || sql.startsWith("select request_hash,response")) return Promise.resolve([]);
      return Promise.resolve(query(sql, actor.person.id) as T[]);
    }
  }
  deps.db = new TransitionDb();
  const jwt = await token({ sub, sessionId });
  return (path: string, body: Record<string, unknown>) => call(deps, path, {
    method: "POST", token: jwt, body, headers: { "idempotency-key": crypto.randomUUID() },
  });
}

Deno.test("REQ-05: повторное подтверждение старой версии не меняет обращение", async () => {
  const id = crypto.randomUUID();
  const post = await transitionFixture("executor", (sql, person) => {
    if (sql.startsWith("select w.id from common_work")) return [];
    if (sql.startsWith("select * from request where")) return [{
      id, building_id: B1, premises_id: null, author_person_id: person, state: "closed", version: 8, is_test: false,
    }];
    if (sql.startsWith("select exists(select 1 from request_participant")) return [{ active_author: true, participant: false }];
    throw new Error(sql);
  });
  const response = await post("/v1/requests/" + id + "/transitions",
    { action: "confirm_result", expected_version: 7, payload: { confirmation_version: 2 } });
  assertEquals(response.status, 409);
  assertEquals((await response.json()).error.code, "CONCURRENT_MODIFICATION");
});

Deno.test("WRK-02: исполнитель получает разные причины конфликта версии и начала непринятого задания", async () => {
  const id = crypto.randomUUID(), requestId = crypto.randomUUID();
  const post = await transitionFixture("executor", (sql, person) => {
    if (sql.startsWith("select t.*") && sql.includes("where t.id=$1")) return [{
      id, request_id: requestId, building_ids: [B1], assignee_person_id: person, is_test: false,
      state: "awaiting_acceptance", version: 3,
    }];
    if (sql.startsWith("select state from request where")) return [{ state: "in_work" }];
    throw new Error(sql);
  });
  for (const [version, code] of [[2, "CONCURRENT_MODIFICATION"], [3, "INVALID_TRANSITION"]] as const) {
    const response = await post("/v1/tasks/" + id + "/transitions", { action: "start", version });
    assertEquals(response.status, 409);
    assertEquals((await response.json()).error.code, code);
  }
});

Deno.test("EMG-05: нельзя завершить аварию при частичном восстановлении или сохраняющейся опасности", async () => {
  const id = crypto.randomUUID(), zones = [crypto.randomUUID(), crypto.randomUUID()];
  const post = await transitionFixture("administrator", (sql, person) => {
    if (sql.startsWith("select * from incident where")) return [{
      id, state: "recovery_check", version: 4, responsible_person_id: person, forecast: "Идёт проверка", is_test: false,
    }];
    if (sql.startsWith("select * from incident_scope")) return zones.map(zone => ({ id: zone, building_id: B1 }));
    throw new Error(sql);
  });
  const input = { action: "complete", expected_version: 4, reason: "Проверка", public_text: "Осмотр завершён",
    recovery_at: "2026-01-01T00:00:00Z", check_method: "Осмотр", final_report: "Проверка зон" };
  const path = "/v1/incidents/" + id + "/transitions";
  const partial = await post(path, { ...input, recovered_scope_ids: zones.slice(0, 1), danger_remains: false });
  assertEquals(partial.status, 409);
  assertEquals((await partial.json()).error.code, "INVALID_TRANSITION");
  const unsafe = await post(path, { ...input, recovered_scope_ids: zones, danger_remains: true });
  assertEquals(unsafe.status, 400);
  assertEquals((await unsafe.json()).error.code, "VALIDATION_FAILED");
});

Deno.test("REG-03b: кабинет выдаёт одну ссылку от имени сотрудника без помещений при повторе запроса", async () => {
  const { deps, admin, audit } = makeDeps();
  const staff = makeTestActor("deputy", [B1]);
  const identity = { sub: "inviter", sessionId: "sid", personId: staff.person.id, profileId: staff.profile.id, actor: staff };
  seedIdentity(admin, identity);
  const id = crypto.randomUUID();
  let inserts = 0;
  let invite: { id: string; token: string; expires_at: string } | undefined;
  deps.db = new class extends AssistantApiTestDb {
    override async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (sql.startsWith("select v.id,v.params")) {
        return [{ id: "rule", params: { hours: 72, clock: "calendar" } }] as T[];
      }
      if (sql.startsWith("insert into invite(")) {
        inserts++;
        assertEquals(params[0], staff.person.id);
        assertEquals(params[3], "cabinet");
        invite = { id, token: String(params[1]), expires_at: String(params[2]) };
        return [invite] as T[];
      }
      if (sql.startsWith("select id,token,expires_at from invite")) {
        assertEquals(params, [id, staff.person.id, "cabinet"]);
        return [invite] as T[];
      }
      if (sql.startsWith("select * from invite where id=")) {
        return [{ ...invite, created_by: staff.person.id, status: "active" }] as T[];
      }
      return await super.query(sql, params);
    }
  }();
  deps.residentBotUsername = "example_resident_bot";
  const path = "/v1/registry/invites";
  const request = { token: await token(identity), method: "POST", body: { created_by: "ignored" }, headers: { "idempotency-key": "invite" } };
  const first = await call(deps, path, request);
  assertEquals(first.status, 201);
  const result = await first.json();
  assertExists(invite);
  assertEquals(result.link, "https://t.me/example_resident_bot?startapp=invite_" + invite.token);
  assertEquals(await (await call(deps, path, request)).json(), result);
  assertEquals(inserts, 1);
  assertEquals(audit.entries.filter(e => e.action === "registration.invite.create").length, 1);

  const other = makeTestActor("administrator", [B1]);
  const otherIdentity = { sub: "other", sessionId: "other-sid", personId: other.person.id, profileId: other.profile.id, actor: other };
  seedIdentity(admin, otherIdentity);
  const revokePath = path + "/" + id + "/revoke";
  assertEquals((await call(deps, revokePath, { ...request, token: await token(otherIdentity), headers: { "idempotency-key": "foreign-revoke" } })).status, 404);
  assertEquals((await call(deps, revokePath, { ...request, headers: { "idempotency-key": "revoke" } })).status, 200);
  admin.assignments.clear();
  assertEquals((await call(deps, path, request)).status, 403);
});
