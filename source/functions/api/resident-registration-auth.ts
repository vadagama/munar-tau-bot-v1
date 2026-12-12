import type { Actor } from "../../core/src/pdp/types.ts";
import { checkSessionLimits } from "../../core/src/auth/session.ts";
import { VERIFIED_TELEGRAM_IDENTITY } from "../../core/src/auth/telegram-identity.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import {
  buildActorForProfile,
  findProfileForAuth,
} from "../../core/src/domains/admin/actor-service.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { can } from "../../core/src/pdp/evaluate.ts";
import type { ApiDeps } from "./deps.ts";

interface Identity {
  telegram_id: string;
  started_at: string;
  expires_at: string | null;
  revoked_before: string | null;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function verifiedResidentIdentity(
  exec: DbExecutor,
  sub: string,
  sessionId: string,
) {
  if (!UUID.test(sub) || !UUID.test(sessionId)) {
    throw new ApiError("UNAUTHENTICATED");
  }
  const [identity] = await exec.query<
    Omit<Identity, "telegram_id"> & { telegram_id: string | null }
  >(
    `with verified_identity as (${VERIFIED_TELEGRAM_IDENTITY}), session_owner as (
       select s.user_id, coalesce(i.telegram_id, linked.telegram_user_id) as telegram_id,
              s.created_at as started_at, s.not_after as expires_at
         from auth.sessions s join verified_identity i on i.user_id = s.user_id
         left join profile linked on linked.supabase_user_id = s.user_id and linked.archived_at is null
        where s.user_id = $1 and s.id = $2
          and (i.telegram_id is null or linked.id is null or linked.telegram_user_id = i.telegram_id)
     )
     select o.telegram_id::text, o.started_at, o.expires_at, l.revoked_before
       from session_owner o
       left join resident_registration_limit l on l.telegram_user_id = o.telegram_id
      where not exists (
        select 1 from profile p where p.telegram_user_id = o.telegram_id
          and p.archived_at is null and p.supabase_user_id <> o.user_id
      )`,
    [sub, sessionId],
  );
  if (!identity) throw new ApiError("UNAUTHENTICATED");
  if (
    (identity.expires_at &&
      new Date(identity.expires_at).getTime() <= Date.now()) ||
    (identity.revoked_before &&
      new Date(identity.started_at) <= new Date(identity.revoked_before))
  ) {
    throw new ApiError("SESSION_EXPIRED");
  }
  if (identity.telegram_id === null) {
    throw new ApiError("TELEGRAM_ID_UNAVAILABLE");
  }
  return { ...identity, telegram_id: identity.telegram_id };
}

export async function limitResidentRegistration(
  exec: DbExecutor,
  telegramId: string,
) {
  const [limit] = await exec.query<{ count: number }>(
    `insert into resident_registration_limit (telegram_user_id, window_at, count)
     values ($1, now(), 1)
     on conflict (telegram_user_id) do update set
       count = case when resident_registration_limit.window_at <= now() - interval '1 minute'
         then 1 else least(resident_registration_limit.count + 1, 121) end,
       window_at = case when resident_registration_limit.window_at <= now() - interval '1 minute'
         then now() else resident_registration_limit.window_at end
     returning count`,
    [telegramId],
  );
  if (!limit || limit.count > 120) throw new ApiError("RATE_LIMITED");
}

export async function residentRegistrationActor(
  deps: ApiDeps,
  exec: DbExecutor,
  identity: Identity,
  sub: string,
  sessionId: string,
  method: string,
) {
  const now = new Date();
  const existing = await deps.admin.getAccessSession(exec, sessionId);
  if (existing) {
    const limits = checkSessionLimits(existing, now);
    if (!limits.ok) throw new ApiError("SESSION_EXPIRED", limits.reason);
  }
  const profile = await findProfileForAuth(deps.admin, exec, sub).catch(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "NO_PROFILE") return null;
      throw error;
    },
  );
  if (profile) {
    if (String(profile.telegramUserId) !== identity.telegram_id) {
      throw new ApiError("FORBIDDEN");
    }
    const session = existing ??
      await deps.admin.ensureAccessSession(exec, sessionId, profile.id, now);
    const limits = checkSessionLimits(session, now);
    if (session.profileId !== profile.id || !limits.ok) {
      throw new ApiError("SESSION_EXPIRED");
    }
    const actor = await buildActorForProfile(deps.admin, exec, profile, now);
    if (
      actor.person.status !== "active" || !can(actor, "registration.self").allow
    ) {
      throw new ApiError("FORBIDDEN");
    }
    if (method !== "GET") {
      await deps.admin.touchAccessSession(
        exec,
        session.id,
        "resident.registration",
        now,
      );
    }
    return actor;
  }
  if (existing) throw new ApiError("SESSION_EXPIRED");

  const [session] = await exec.query<
    { started_at: string; last_activity_at: string; revoked_at: string | null }
  >(
    `insert into resident_registration_session (id, telegram_user_id, started_at, last_activity_at)
     values ($1, $2, $3, $3)
     on conflict (id) do update set telegram_user_id = excluded.telegram_user_id
       where resident_registration_session.telegram_user_id = excluded.telegram_user_id
     returning started_at, last_activity_at, revoked_at`,
    [sessionId, identity.telegram_id, identity.started_at],
  );
  if (!session) throw new ApiError("SESSION_EXPIRED");
  const limits = checkSessionLimits({
    startedAt: session.started_at,
    lastActivityAt: session.last_activity_at,
    revokedAt: session.revoked_at,
  }, now);
  if (!limits.ok) throw new ApiError("SESSION_EXPIRED", limits.reason);
  if (method !== "GET") {
    await exec.query(
      "update resident_registration_session set last_activity_at=$2 where id=$1",
      [sessionId, now.toISOString()],
    );
  }
  return null;
}

export interface ResidentIdentity {
  supabaseUserId?: string;
  identify(exec: DbExecutor): Promise<Identity>;
  resolveActor(exec: DbExecutor, identity: Identity, method: string): Promise<Actor | null>;
}

export function oidcResidentIdentity(deps: ApiDeps, sub: string, sessionId: string): ResidentIdentity {
  return {
    supabaseUserId: sub,
    identify: (exec) => verifiedResidentIdentity(exec, sub, sessionId),
    resolveActor: (exec, identity, method) => residentRegistrationActor(deps, exec, identity, sub, sessionId, method),
  };
}
