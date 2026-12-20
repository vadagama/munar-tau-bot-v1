import { type EnvSource, optionalEnv, requireEnv } from "../../core/src/config/env.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { buildActorForProfile } from "../../core/src/domains/admin/actor-service.ts";
import { SESSION_IDLE_LIMIT_MS } from "../../core/src/pdp/actor.ts";
import { isSessionActivityRoute } from "../../core/src/auth/session.ts";
import type { ApiDeps } from "../api/deps.ts";
import { matchRoute } from "../api/handlers.ts";
import { errorResponse, jsonResponse, preflightResponse, readJsonBody } from "../api/http.ts";
import { bearerToken, defaultDeps, dispatchAuthenticatedRoute, normalizePath } from "../api/index.ts";
import { handleResidentInvite, INVITE_ACCEPT, INVITE_PREVIEW } from "../api/resident-invite.ts";
import { handleResidentRegistration, RESIDENT_REGISTRATION, RESIDENT_REGISTRATION_METHODS } from "../api/resident-registration.ts";
import { limitResidentRegistration, type ResidentIdentity } from "../api/resident-registration-auth.ts";
import { digest, hex, verifyLaunch } from "./launch.ts";

const SHARED_ROUTES = new Set([
  "GET /v1/resident/favorites",
  "GET /v1/resident/favorites/:type/:source_id",
  "PUT /v1/resident/favorites/:type/:source_id",
  "DELETE /v1/resident/favorites/:type/:source_id",
  "POST /v1/requests",
  "GET /v1/requests/context",
  "GET /v1/requests/:id/visits",
  "PATCH /v1/visits/:id",
  "POST /v1/requests/:id/messages",
  "POST /v1/requests/:id/transitions",
  "PATCH /v1/requests/:id",
  "DELETE /v1/requests/:id/draft",
  "POST /v1/requests/:id/rating",
  "GET /v1/requests/:id/share-candidates",
  "POST /v1/requests/:id/participants",
  "DELETE /v1/requests/:id/participants/:person",
  "POST /v1/files/upload-url",
  "POST /v1/files/:id/retry",
  "POST /v1/files/:id/upload",
  "POST /v1/files/:id/complete",
  "GET /v1/files/:id/url",
  "GET /v1/notifications/preferences",
  "POST /v1/notifications/preferences",
]);

interface LaunchSession {
  id: string;
  telegram_id: string;
  started_at: string;
  last_activity_at: string;
  expires_at: string;
  revoked_before: string | null;
}

async function activeSession(exec: DbExecutor, tokenHash: string): Promise<LaunchSession> {
  const [row] = await exec.query<LaunchSession>(
    `select s.id,s.telegram_user_id::text as telegram_id,s.started_at,s.last_activity_at,
            s.started_at + interval '12 hours' as expires_at, l.revoked_before
       from resident_telegram_session s
       left join resident_registration_limit l on l.telegram_user_id=s.telegram_user_id
      where s.token_hash=$1 and s.revoked_at is null
        and s.started_at > now() - interval '12 hours'
        and s.last_activity_at > now() - $2::double precision * interval '1 millisecond'
        and (l.revoked_before is null or s.started_at > l.revoked_before)`,
    [tokenHash, SESSION_IDLE_LIMIT_MS],
  );
  if (!row) throw new ApiError("SESSION_EXPIRED");
  return row;
}

async function residentActor(deps: ApiDeps, exec: DbExecutor, telegramId: string) {
  const [row] = await exec.query<{ id: string }>(
    "select id from profile where telegram_user_id=$1 and archived_at is null and not is_test",
    [telegramId],
  );
  if (!row) return null;
  const profile = await deps.admin.getProfile(exec, row.id);
  if (!profile || profile.archivedAt || profile.isTest || profile.telegramUserId !== telegramId) return null;
  const actor = await buildActorForProfile(deps.admin, exec, profile, new Date());
  if (actor.person.isTest || actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return { ...actor, assignments: [] };
}

export async function handle(
  request: Request,
  env: EnvSource,
  getDeps: () => Promise<ApiDeps> = () => defaultDeps(env),
): Promise<Response> {
  const origin = optionalEnv(env, "RESIDENT_WEB_ORIGIN") ?? "https://osi-resident.pages.dev";
  try {
    if (request.method === "OPTIONS") return preflightResponse(request, origin);
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const launch = request.method === "POST" && path === "/v1/session";
    const token = launch ? null : bearerToken(request);
    if (token !== null && !/^[0-9a-f]{64}$/.test(token)) throw new ApiError("UNAUTHENTICATED");
    const deps = await getDeps();

    if (launch) {
      const { init_data } = await readJsonBody(request);
      const identity = await verifyLaunch(init_data, requireEnv(env, "TELEGRAM_BOT_TOKEN"));
      const newToken = hex(crypto.getRandomValues(new Uint8Array(32)));
      const [inserted] = await deps.db.query<{ id: string }>(
        `insert into resident_telegram_session(telegram_user_id,launch_hash,token_hash)
         values ($1,$2,$3) on conflict(launch_hash) do nothing returning id`,
        [identity.telegramId, identity.launchHash, await digest(newToken)],
      );
      if (!inserted) throw new ApiError("SESSION_EXPIRED", "Откройте приложение заново в Telegram");
      return jsonResponse(request, origin, 201, { token: newToken, route: identity.route });
    }

    const tokenHash = await digest(token!);
    const session = await activeSession(deps.db, tokenHash);
    if (request.method === "DELETE" && path === "/v1/session") {
      await deps.db.query("update resident_telegram_session set revoked_at=now() where id=$1", [session.id]);
      return jsonResponse(request, origin, 200, { ok: true });
    }

    if (isSessionActivityRoute(request.method, path)) {
      await limitResidentRegistration(deps.db, session.telegram_id);
      if (request.method === "POST") {
        const [updated] = await deps.db.query(
          `update resident_telegram_session s set last_activity_at=now()
           where s.id=$1 and s.revoked_at is null
             and s.started_at > now() - interval '12 hours'
             and s.last_activity_at > now() - $2::double precision * interval '1 millisecond'
             and not exists (select 1 from resident_registration_limit l
               where l.telegram_user_id=s.telegram_user_id and l.revoked_before >= s.started_at)
           returning s.id`,
          [session.id, SESSION_IDLE_LIMIT_MS],
        );
        if (!updated) throw new ApiError("SESSION_EXPIRED");
      }
      return jsonResponse(request, origin, 200, { ok: true });
    }
    const auth: ResidentIdentity = {
      identify: (exec) => activeSession(exec, tokenHash),
      resolveActor: (exec, identity) => residentActor(deps, exec, identity.telegram_id),
    };
    if (path === RESIDENT_REGISTRATION && RESIDENT_REGISTRATION_METHODS.includes(request.method)) {
      return await handleResidentRegistration(request, origin, deps, auth);
    }
    if (request.method === "POST" && (path === INVITE_PREVIEW || path === INVITE_ACCEPT)) {
      return await handleResidentInvite(request, origin, deps, auth, path === INVITE_PREVIEW);
    }
    const matched = matchRoute(request.method, path);
    if (!matched || (
      !/^\/v1\/resident\/(?:premises|requests|access-applications|notifications|community)(?:\/|$)/.test(matched.route.path) &&
      !SHARED_ROUTES.has(`${matched.route.method} ${matched.route.path}`)
    )) throw new ApiError("NOT_FOUND");
    const actor = await residentActor(deps, deps.db, session.telegram_id);
    if (!actor) throw new ApiError("NO_PROFILE");
    await deps.rateLimit?.(actor.profile.id);
    return await dispatchAuthenticatedRoute(request, url, deps, actor, {
      id: session.id,
      profileId: actor.profile.id,
      startedAt: session.started_at,
      lastActivityAt: session.last_activity_at,
      lastActivityKind: "resident.telegram",
      revokedAt: null,
    }, matched, origin);
  } catch (error) {
    return errorResponse(request, origin, error);
  }
}

if (import.meta.main) Deno.serve((request) => handle(request, (name) => Deno.env.get(name)));
