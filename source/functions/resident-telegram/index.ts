import { readBody } from "../_shared/bounded-json.ts";
import { verifyTelegramLaunch } from "../../core/src/auth/telegram-mini-app.ts";
import { botTokenEnv } from "../../core/src/bot/bots.ts";
import { actorForTelegram } from "../../core/src/bot/registration.ts";
import { buildAuditInput } from "../../core/src/domains/audit/entry.ts";
import { optionalEnv, requireEnv, type EnvSource } from "../../core/src/config/env.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { can } from "../../core/src/pdp/evaluate.ts";
import { defaultDeps, type ApiDeps } from "../api/deps.ts";
import { matchRoute } from "../api/handlers.ts";
import { errorResponse, jsonResponse, preflightResponse } from "../api/http.ts";
import { readMiniSession, revokeMiniSession, startMiniSession } from "./sessions.ts";

const sessionPath = "/v1/resident/telegram/session";
const allowed = new Set([
  "GET /v1/meta/me",
  "GET /v1/resident/requests",
  "GET /v1/requests/:id",
  "POST /v1/requests",
  "POST /v1/requests/:id/transitions",
  "GET /v1/resident/access-applications",
  "GET /v1/resident/access-applications/context",
  "GET /v1/resident/access-applications/:id",
  "PATCH /v1/resident/access-applications/:id",
  "POST /v1/resident/access-applications/drafts",
  "POST /v1/resident/access-applications/:id/submit",
  "POST /v1/resident/access-applications/:id/actions",
  "POST /v1/files/upload-url",
  "POST /v1/files/:id/retry",
  "POST /v1/files/:id/upload",
  "POST /v1/files/:id/complete",
  "GET /v1/files/:id/url",
  "GET /v1/incidents",
  "GET /v1/incidents/:id",
  "GET /v1/incidents/:id/updates",
  "GET /v1/publications",
  "GET /v1/publications/:id",
  "GET /v1/publications/:id/updates",
  "GET /v1/polls",
  "GET /v1/polls/:id",
  "GET /v1/polls/:id/results",
  "POST /v1/polls/:id/answer",
  "PATCH /v1/polls/:id/answer",
]);

export function matchResidentRoute(method: string, path: string) {
  const match = matchRoute(method, path);
  return match?.route.evaluateAs === "effective" && allowed.has(`${method} ${match.route.path}`) ? match : null;
}

function bearer(request: Request) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new ApiError("UNAUTHENTICATED");
  return token;
}

export async function handleResidentTelegram(
  request: Request,
  env: EnvSource,
  getDeps: () => Promise<ApiDeps> = () => defaultDeps(env),
  resolveActor = actorForTelegram,
): Promise<Response> {
  const origin = optionalEnv(env, "RESIDENT_TELEGRAM_ORIGIN") ?? "https://osi-resident.pages.dev";
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/(?:functions\/v1\/|v1\/)?resident-telegram(?=\/)/, "");
  const method = request.method;
  try {
    const suppliedOrigin = request.headers.get("origin");
    if (suppliedOrigin !== null && suppliedOrigin !== origin) throw new ApiError("FORBIDDEN");
    if (method === "OPTIONS") return preflightResponse(request, origin);
    const isSession = path === sessionPath;
    const route = isSession ? null : matchResidentRoute(method, path);
    if (!route && !(isSession && ["GET", "POST", "DELETE"].includes(method))) throw new ApiError("NOT_FOUND");

    if (isSession && method === "POST") {
      const input = await readBody(request, 12 * 1024);
      const launch = await verifyTelegramLaunch(input.init_data, requireEnv(env, botTokenEnv("resident")), new Date());
      const secret = requireEnv(env, "RESIDENT_TELEGRAM_SESSION_SECRET");
      if (!/^[a-f0-9]{64}$/.test(secret)) throw new ApiError("INTERNAL");
      const deps = await getDeps();
      const actor = await resolveActor(deps, launch.telegramId);
      const profileId = actor?.person.status === "active" && actor.profile.isTest === actor.person.isTest ? actor.profile.id : null;
      if (profileId) await deps.rateLimit?.(profileId);
      const issued = await startMiniSession(deps.db, launch, profileId, secret, input.exchange_nonce);
      return jsonResponse(request, origin, 200, {
        token: issued.token, expires_at: issued.expiresAt, profile_state: profileId ? "ready" : "registration_required",
        language: actor?.profile.language ?? null, start_param: launch.startParam, profile_id: profileId,
      });
    }

    const token = bearer(request);
    const deps = await getDeps();
    if (isSession && method === "DELETE") {
      await revokeMiniSession(deps.db, token);
      return jsonResponse(request, origin, 200, { ok: true });
    }
    const session = await readMiniSession(deps.db, token, !isSession);
    if (session.profile_id === null) {
      if (!isSession) throw new ApiError("NO_PROFILE");
      return jsonResponse(request, origin, 200, { profile_state: "registration_required" });
    }
    const current = await resolveActor(deps, session.telegram_user_id);
    if (!current || current.profile.id !== session.profile_id || current.person.status !== "active" ||
      current.profile.isTest !== current.person.isTest) {
      await revokeMiniSession(deps.db, token);
      throw new ApiError("SESSION_EXPIRED");
    }
    if (isSession) return jsonResponse(request, origin, 200, { profile_state: "ready" });
    if (!route) throw new ApiError("NOT_FOUND");
    await deps.rateLimit?.(current.profile.id);
    const actor = { profile: current.profile, person: current.person, assignments: [], assignedRoles: [], emulation: null };
    const body = method === "GET" || route.route.path === "/v1/files/:id/upload"
      ? {} : await readBody(request, 64 * 1024);
    if (route.route.path === "/v1/requests/:id/transitions" &&
      body.action !== "answer_clarification" && body.action !== "confirm_result" && body.action !== "return_result") {
      throw new ApiError("FORBIDDEN");
    }
    const ctx = {
      request, url, deps, actor, realActor: actor, params: route.params, body,
      session: { id: session.id, profileId: session.profile_id, startedAt: session.started_at,
        lastActivityAt: session.last_activity_at, lastActivityKind: "resident-telegram", revokedAt: null },
    };
    const resource = route.route.resource ? await route.route.resource(ctx) : {};
    const decision = can(actor, route.route.action, resource);
    if (!decision.allow) {
      try {
        await deps.audit.append(deps.db, buildAuditInput(actor, {
          action: route.route.action, entityType: "access", reason: decision.reason,
          meta: { method, path: route.route.path, channel: "resident-telegram" },
        }));
      } catch {
        // Недоступный журнал не заменяет отказ в доступе ошибкой транспорта.
      }
      throw new ApiError("FORBIDDEN", decision.reason);
    }
    const result = await route.route.handler(ctx);
    return jsonResponse(request, origin, result.status ?? 200, result.body);
  } catch (error) {
    return errorResponse(request, origin, error);
  }
}

if (import.meta.main) Deno.serve(request => handleResidentTelegram(request, name => Deno.env.get(name)));
