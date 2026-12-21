import { verifyTelegramLaunch } from "../../core/src/auth/telegram-mini-app.ts";
import { verifyJwt } from "../../core/src/auth/jwt.ts";
import {
  checkSessionLimits,
  isSessionActivityRoute,
} from "../../core/src/auth/session.ts";
import { actorForTelegram } from "../../core/src/bot/registration.ts";
import { botTokenEnv } from "../../core/src/bot/bots.ts";
import {
  type EnvSource,
  optionalEnv,
  requireEnv,
} from "../../core/src/config/env.ts";
import {
  buildActorForProfile,
  findProfileForAuth,
} from "../../core/src/domains/admin/actor-service.ts";
import { buildAuditInput } from "../../core/src/domains/audit/entry.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { can } from "../../core/src/pdp/evaluate.ts";
import { readBody } from "../_shared/bounded-json.ts";
import { miniSessions } from "../_shared/mini-sessions.ts";
import { type ApiDeps, defaultDeps } from "../api/deps.ts";
import { errorResponse, jsonResponse, preflightResponse } from "../api/http.ts";
import { canOpenRequests, canOpenWorker, matchWorkerRoute } from "./access.ts";
import { listWorkerNotices } from "./notices.ts";

const sessionPath = "/v1/worker/telegram/session";
const noticesPath = "/v1/worker/notices";
const { startMiniSession, readMiniSession, revokeMiniSession } = miniSessions(
  "worker_telegram_session",
);
const opaque = /^[a-f0-9]{64}$/;

async function fromOidc(
  deps: ApiDeps,
  token: string,
  now: Date,
) {
  const claims = await verifyJwt(token, deps.jwtKeys);
  if (!claims.sessionId) throw new ApiError("UNAUTHENTICATED");
  const profile = await findProfileForAuth(deps.admin, deps.db, claims.sub);
  const session = await deps.admin.ensureAccessSession(
    deps.db,
    claims.sessionId,
    profile.id,
    now,
  );
  if (session.profileId !== profile.id || !checkSessionLimits(session, now).ok) {
    throw new ApiError("SESSION_EXPIRED");
  }
  const actor = await buildActorForProfile(deps.admin, deps.db, profile, now);
  if (!deps.demoEnvironment && !claims.mfa && actor.assignedRoles?.includes("root_admin")) {
    throw new ApiError("FORBIDDEN", "Для Root Admin требуется второй фактор");
  }
  return { actor, session };
}

export async function handleWorker(
  request: Request,
  env: EnvSource,
  getDeps: () => Promise<ApiDeps> = () => defaultDeps(env),
  resolveActor = actorForTelegram,
): Promise<Response> {
  const origin = optionalEnv(env, "WORKER_TELEGRAM_ORIGIN") ??
    "https://osi-worker.pages.dev";
  const url = new URL(request.url);
  const path = url.pathname.replace(
    /^\/(?:functions\/v1\/|v1\/)?worker-telegram(?=\/)/,
    "",
  );
  const method = request.method;
  const reply = (body: unknown, status = 200) =>
    jsonResponse(request, origin, status, body);
  try {
    const supplied = request.headers.get("origin");
    if (supplied !== null && supplied !== origin) {
      throw new ApiError("FORBIDDEN");
    }
    if (method === "OPTIONS") return preflightResponse(request, origin);
    const matched = matchWorkerRoute(method, path);
    const exchange = path === sessionPath && method === "POST";
    const revoke = path === sessionPath && method === "DELETE";
    const notices = path === noticesPath && method === "GET";
    const sessionActivity = isSessionActivityRoute(method, path);
    if (!exchange && !revoke && !notices && !matched && !sessionActivity) {
      throw new ApiError("NOT_FOUND");
    }
    if (exchange) {
      const body = await readBody(request, 12 * 1024);
      const launch = await verifyTelegramLaunch(
        body.init_data,
        requireEnv(env, botTokenEnv("worker")),
        new Date(),
      );
      const secret = requireEnv(env, "WORKER_TELEGRAM_SESSION_SECRET");
      if (!opaque.test(secret)) throw new ApiError("INTERNAL");
      const deps = await getDeps();
      const actor = await resolveActor(deps, launch.telegramId);
      if (!actor || !canOpenWorker(actor)) throw new ApiError("FORBIDDEN");
      await deps.rateLimit?.(actor.profile.id);
      const issued = await startMiniSession(
        deps.db,
        launch,
        actor.profile.id,
        secret,
        body.exchange_nonce,
      );
      return reply({
        token: issued.token,
        start_param: launch.startParam,
        expires_at: issued.expiresAt,
      });
    }
    const token = /^Bearer (\S+)$/.exec(
      request.headers.get("authorization") ?? "",
    )?.[1];
    if (!token || revoke && !opaque.test(token)) {
      throw new ApiError("UNAUTHENTICATED");
    }
    const deps = await getDeps();
    if (revoke) {
      await revokeMiniSession(deps.db, token);
      return reply({ ok: true });
    }
    const now = new Date();
    const miniApp = opaque.test(token);
    const { actor, session } = miniApp
      ? await (async () => {
        const stored = await readMiniSession(
          deps.db,
          token,
          false,
        );
        const current = await resolveActor(deps, stored.telegram_user_id);
        if (
          !stored.profile_id || !current ||
          current.profile.id !== stored.profile_id || !canOpenWorker(current)
        ) {
          await revokeMiniSession(deps.db, token);
          throw new ApiError("SESSION_EXPIRED");
        }
        return {
          actor: current,
          session: {
            id: stored.id,
            profileId: stored.profile_id,
            startedAt: stored.started_at,
            lastActivityAt: stored.last_activity_at,
            lastActivityKind: "worker-telegram",
            revokedAt: null,
          },
        };
      })()
      : await fromOidc(deps, token, now);
    if (!canOpenWorker(actor)) throw new ApiError("FORBIDDEN");
    await deps.rateLimit?.(actor.profile.id);
    if (sessionActivity) {
      if (method === "POST") {
        if (miniApp) await readMiniSession(deps.db, token, true);
        else await deps.admin.touchAccessSession(deps.db, session.id, "interaction", now);
      }
      return reply({ ok: true });
    }
    if (notices) return reply(await listWorkerNotices(deps, actor));
    if (
      !matched || (path.startsWith("/v1/requests") && !canOpenRequests(actor))
    ) throw new ApiError("NOT_FOUND");
    const body = ["GET", "DELETE"].includes(method) ||
        matched.route.path === "/v1/files/:id/upload"
      ? {}
      : await readBody(request, 64 * 1024);
    if (
      matched.route.path === "/v1/files/upload-url" &&
      body.owner_type !== "task"
    ) throw new ApiError("FORBIDDEN");
    if (matched.route.path.startsWith("/v1/files/") && matched.params.id) {
      const [file] = await deps.db.query<{ owner_type: string }>(
        "select owner_type from attachment where id=$1",
        [matched.params.id],
      );
      const allowedOwner = method === "GET"
        ? [
          "task",
          "access_application",
          ...(canOpenRequests(actor) ? ["request", "message"] : []),
        ]
        : ["task"];
      if (!file || !allowedOwner.includes(file.owner_type)) {
        throw new ApiError("NOT_FOUND");
      }
    }
    if (
      matched.route.path === "/v1/requests/:id/messages" &&
      body.channel !== "resident"
    ) throw new ApiError("FORBIDDEN");
    if (
      matched.route.path === "/v1/requests/:id/transitions" &&
      !["start_review", "submit_result", "ask_clarification", "resolve_clarification", "hold", "resume", "reject"].includes(String(body.action))
    ) {
      throw new ApiError("FORBIDDEN");
    }
    if (
      matched.route.path === "/v1/tasks/:id/transitions" &&
      !["accept", "start", "approve", "return"].includes(String(body.action))
    ) {
      throw new ApiError("FORBIDDEN");
    }
    const ctx = {
      request,
      url,
      deps,
      actor,
      realActor: actor,
      session,
      params: matched.params,
      body,
    };
    const resource = matched.route.resource
      ? await matched.route.resource(ctx)
      : {};
    const decision = can(actor, matched.route.action, resource);
    if (!decision.allow) {
      try {
        await deps.audit.append(
          deps.db,
          buildAuditInput(actor, {
            action: matched.route.action,
            entityType: "access",
            reason: decision.reason,
            meta: { method, path: matched.route.path, channel: "worker-web" },
          }),
        );
      } catch { /* Сохраняем отказ при недоступном журнале. */ }
      throw new ApiError("FORBIDDEN", decision.reason);
    }
    const result = await matched.route.handler(ctx);
    return reply(result.body, result.status);
  } catch (error) {
    return errorResponse(request, origin, error);
  }
}
if (import.meta.main) {
  Deno.serve((request) => handleWorker(request, (name) => Deno.env.get(name)));
}
