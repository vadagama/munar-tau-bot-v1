// Функция api — единый роутер REST /v1 (LLD-01 §2, LLD-03).
// Конвейер VS-1 (план среза): CORS/preflight → health → JWT (HS256) → профиль
// (NO_PROFILE) → сеанс (ensure/touch/check SESSION_EXPIRED) → Actor (+эмуляция)
// → маршрут → PDP → обработчик → аудит отказов/чтения журнала → ответы
// no-store + CORS. Проверка полномочий — на сервере при каждом запросе (PDP).
//
// Защита: verify_jwt = true проверяет Bearer на платформе (supabase/config.toml);
// собственная проверка подписи HS256 — вторая линия (AGENTS.md, границы).

import { type EnvSource, optionalEnv } from "../../core/src/config/env.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { verifyJwt } from "../../core/src/auth/jwt.ts";
import { checkSessionLimits, isSessionActivityRoute } from "../../core/src/auth/session.ts";
import { can } from "../../core/src/pdp/evaluate.ts";
import type { ResourceRef } from "../../core/src/pdp/types.ts";
import type { Actor } from "../../core/src/pdp/types.ts";
import { buildActorForProfile, findProfileForAuth } from "../../core/src/domains/admin/actor-service.ts";
import { buildAuditInput } from "../../core/src/domains/audit/entry.ts";
import { recordAssistantUsage } from "../../core/src/domains/assistant/service.ts";
import { defaultDeps, type ApiDeps } from "./deps.ts";

export { defaultDeps, type ApiDeps };
import {
  errorResponse,
  jsonResponse,
  preflightResponse,
  readJsonBody,
} from "./http.ts";
import { matchRoute, type RouteContext } from "./handlers.ts";

import { limitResidentRegistration, oidcResidentIdentity } from "./resident-registration-auth.ts";
import { handleResidentInvite, INVITE_ACCEPT, INVITE_PREVIEW } from "./resident-invite.ts";
import { handleResidentRegistration, RESIDENT_REGISTRATION, RESIDENT_REGISTRATION_METHODS } from "./resident-registration.ts";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/** Ответ health-check: без персональных данных (LLD-03 §3.1, OPS-02). */
function health(): Response {
  return new Response(
    JSON.stringify({ status: "ok", service: "api", time: new Date().toISOString() }),
    { status: 200, headers: { ...JSON_HEADERS, "cache-control": "no-store" } },
  );
}

/** Bearer-токен из заголовка; отсутствие — UNAUTHENTICATED. */
export function bearerToken(request: Request): string {
  const header = request.headers.get("authorization");
  if (header === null || !header.startsWith("Bearer ")) {
    throw new ApiError("UNAUTHENTICATED");
  }
  const token = header.slice("Bearer ".length).trim();
  if (token === "") throw new ApiError("UNAUTHENTICATED");
  return token;
}

/** Путь внутри функции: /functions/v1/api/v1/... → /v1/... */
export function normalizePath(pathname: string): string {
  const stripped = pathname.replace(/^\/functions\/v1\/[^/]+/, "");
  const index = stripped.indexOf("/v1/");
  return index === -1 ? "/" : stripped.slice(index);
}

interface RequestContext {
  request: Request;
  url: URL;
  path: string;
  cabinetOrigin: string | undefined;
  getDeps: () => Promise<ApiDeps>;
}

/**
 * Обработка запроса. Зависимости читаются лениво (после проверки заголовка):
 * smoke-тесты без env получают 401, а не ошибку конфигурации.
 */
async function processRequest(ctx: RequestContext): Promise<Response> {
  const { request, url, path, cabinetOrigin } = ctx;
  try {
    if (request.method === "OPTIONS") {
      return preflightResponse(request, cabinetOrigin);
    }

    if (request.method === "GET" && path === "/v1/meta/health") {
      return health();
    }

    // ── Сервисный учёт расхода ассистента (ADR-021) ─────────────────────
    // Вызывает Worker (X_ASSISTANT_SECRET по образцу X_JOBS_SECRET в jobs),
    // не браузер: JWT-конвейер ниже — только для кабинета. Идемпотентность
    // повтора — уникальный operation_id в assistant_usage_ledger.
    if (request.method === "POST" && path === "/v1/assistant/usage") {
      const deps = await ctx.getDeps();
      const expected = deps.assistantSecret;
      if (expected === undefined) {
        throw new ApiError("INTERNAL", "ASSISTANT_SECRET не настроен в среде");
      }
      if (request.headers.get("x-assistant-secret") !== expected) {
        throw new ApiError("UNAUTHENTICATED");
      }
      return jsonResponse(
        request,
        cabinetOrigin,
        200,
        await recordAssistantUsage(deps, await readJsonBody(request)),
      );
    }

    // ── Аутентификация (ADR-001, LLD-03 §1) ────────────────────────────
    const token = bearerToken(request);
    const deps = await ctx.getDeps();
    const claims = await verifyJwt(token, deps.jwtKeys);
    if (claims.sessionId === null) {
      throw new ApiError("UNAUTHENTICATED", "В токене нет идентификатора сеанса");
    }

    if (path === RESIDENT_REGISTRATION && RESIDENT_REGISTRATION_METHODS.includes(request.method)) {
      return await handleResidentRegistration(request, cabinetOrigin, deps, oidcResidentIdentity(deps, claims.sub, claims.sessionId));
    }

    if (request.method === "POST" && (path === INVITE_ACCEPT || path === INVITE_PREVIEW)) {
      return await handleResidentInvite(request, cabinetOrigin, deps, oidcResidentIdentity(deps, claims.sub, claims.sessionId), path === INVITE_PREVIEW);
    }

    // ── Профиль (вход не выдаёт роль) и сеанс (AUTH-06) ─────────────────────
    const now = new Date();
    const sessionActivity = isSessionActivityRoute(request.method, path);
    const profile = await findProfileForAuth(deps.admin, deps.db, claims.sub).catch((error: unknown) => {
      if (sessionActivity && error instanceof ApiError && error.code === "NO_PROFILE") return null;
      throw error;
    });
    if (!profile) {
      // В анкете жителя ещё может не быть прикладного профиля.
      const identity = oidcResidentIdentity(deps, claims.sub, claims.sessionId);
      await deps.db.transaction(async (exec) => {
        const verified = await identity.identify(exec);
        await limitResidentRegistration(exec, verified.telegram_id);
        await identity.resolveActor(exec, verified, request.method);
      });
      return jsonResponse(request, cabinetOrigin, 200, { ok: true });
    }
    const session = await deps.admin.ensureAccessSession(deps.db, claims.sessionId, profile.id, now);
    const limits = checkSessionLimits(session, now);
    if (session.profileId !== profile.id) throw new ApiError("SESSION_EXPIRED");
    if (!limits.ok) {
      throw new ApiError("SESSION_EXPIRED", limits.reason);
    }

    await deps.rateLimit?.(profile.id);

    const actor = await buildActorForProfile(deps.admin, deps.db, profile, now);
    if (!deps.demoEnvironment && !claims.mfa &&
        actor.assignedRoles?.includes("root_admin")) {
      throw new ApiError("FORBIDDEN", "Для Root Admin требуется второй фактор");
    }

    if (sessionActivity) {
      if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
      if (request.method === "POST") {
        await deps.admin.touchAccessSession(deps.db, session.id, "interaction", now);
      }
      return jsonResponse(request, cabinetOrigin, 200, { ok: true });
    }

    // ── Маршрут ─────────────────────────────────────────────────────────────
    const matched = matchRoute(request.method, path);
    if (!matched) {
      throw new ApiError("NOT_FOUND", "Маршрут не найден");
    }

    return await dispatchAuthenticatedRoute(request, url, deps, actor, session, matched, cabinetOrigin, claims.mfa);
  } catch (error) {
    return errorResponse(request, cabinetOrigin, error);
  }
}

export async function dispatchAuthenticatedRoute(
  request: Request,
  url: URL,
  deps: ApiDeps,
  actor: Actor,
  session: RouteContext["session"],
  matched: NonNullable<ReturnType<typeof matchRoute>>,
  cabinetOrigin: string | undefined,
  mfa?: boolean,
): Promise<Response> {
  const routeCtx: RouteContext = {
    request,
    url,
    deps,
    actor,
    realActor: actor,
    session,
    mfa,
    params: matched.params,
    body: await readBodyFor(request.method, request),
  };

  // ── PDP (LLD-01 §3.1): проверка полномочий текущего профиля ─────────
  const resource: ResourceRef = matched.route.resource
    ? await matched.route.resource(routeCtx)
    : {};
  const decision = can(actor, matched.route.action, resource);
  if (!decision.allow) {
    // Отказ — событие журнала (AUD-01); сбой журнала не превращает 403 в 500.
    try {
      await deps.audit.append(deps.db, buildAuditInput(actor, {
        action: matched.route.action,
        entityType: "access",
        reason: decision.reason,
        meta: { method: request.method, path: url.pathname },
      }));
    } catch {
      // журнал недоступен — отказ всё равно возвращается
    }
    throw new ApiError("FORBIDDEN", decision.reason);
  }

  const result = await matched.route.handler(routeCtx);
  return jsonResponse(request, cabinetOrigin, result.status ?? 200, result.body);
}

/** Тело читается только у методов с содержимым (LLD-03 §1). */
function readBodyFor(method: string, request: Request): Promise<Record<string, unknown>> {
  if (method === "GET" || method === "DELETE") return Promise.resolve({});
  if (method === "POST" && new URL(request.url).pathname.endsWith("/upload") && request.headers.get("content-type") === "application/octet-stream") return Promise.resolve({});
  return readJsonBody(request);
}

/**
 * Продакшн-вход: зависимости из env. SUPABASE_JWKS и SUPABASE_DB_URL
 * инжектируются платформой; CABINET_ORIGIN — наш секрет функции. CORS-заголовки
 * резолвятся до зависимостей — preflight и smoke-запросы без токена не требуют
 * конфигурации.
 */
function originList(request: Request, env: EnvSource): string | undefined {
  const resident = optionalEnv(env, "RESIDENT_WEB_ORIGIN") ?? "https://osi-resident.pages.dev";
  const origin = request.headers.get("origin");
  return origin && resident.split(",").some(value => value.trim() === origin)
    ? origin
    : optionalEnv(env, "CABINET_ORIGIN");
}

export function handle(request: Request, env: EnvSource): Promise<Response> {
  return processRequest({
    request,
    url: new URL(request.url),
    path: normalizePath(new URL(request.url).pathname),
    cabinetOrigin: originList(request, env),
    getDeps: () => defaultDeps(env),
  });
}

/** Вход для тестов: зависимости подставлены (фейки вместо БД). */
export function handleWithDeps(request: Request, deps: ApiDeps): Promise<Response> {
  return processRequest({
    request,
    url: new URL(request.url),
    path: normalizePath(new URL(request.url).pathname),
    cabinetOrigin: deps.cabinetOrigin,
    getDeps: () => Promise.resolve(deps),
  });
}

if (import.meta.main) {
  Deno.serve((request: Request) => handle(request, (name) => Deno.env.get(name)));
}
