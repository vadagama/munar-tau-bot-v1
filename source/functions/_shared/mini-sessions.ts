import {
  miniAppToken,
  miniAppTokenHash,
} from "../../core/src/auth/telegram-mini-app.ts";
import type { DbClient, DbExecutor } from "../../core/src/db/client.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import {
  SESSION_IDLE_LIMIT_MS,
  SESSION_TOTAL_LIMIT_MS,
} from "../../core/src/pdp/actor.ts";

type Session = {
  id: string;
  profile_id: string | null;
  telegram_user_id: string;
  started_at: string;
  last_activity_at: string;
};

const projection =
  "id,profile_id,telegram_user_id::text,started_at,last_activity_at";
const active =
  "revoked_at is null and started_at > now() - $2 * interval '1 millisecond' and last_activity_at > now() - $3 * interval '1 millisecond'";

export function miniSessions(
  table: "resident_telegram_session" | "worker_telegram_session",
) {
  async function startMiniSession(
    db: DbClient,
    launch: { launchHash: string; telegramId: string },
    profileId: string | null,
    secret: string,
    nonce: unknown,
  ) {
    const token = await miniAppToken(secret, launch.launchHash, nonce);
    const hash = await miniAppTokenHash(token);
    const session = await db.transaction(async (exec) => {
      const [created] = await exec.query<Session>(
        `insert into ${table}(launch_hash,token_hash,telegram_user_id,profile_id)
       values($1,$2,$3,$4) on conflict(launch_hash) do nothing returning ${projection}`,
        [launch.launchHash, hash, launch.telegramId, profileId],
      );
      if (created) return created;
      const [previous] = await exec.query<Session>(
        `select ${projection} from ${table}
       where token_hash=$1 and ${active} and launch_hash=$4
         and telegram_user_id=$5 and profile_id is not distinct from $6::uuid`,
        [
          hash,
          SESSION_TOTAL_LIMIT_MS,
          SESSION_IDLE_LIMIT_MS,
          launch.launchHash,
          launch.telegramId,
          profileId,
        ],
      );
      if (!previous) throw new ApiError("UNAUTHENTICATED");
      return previous;
    });
    return {
      token,
      session,
      expiresAt: new Date(
        new Date(session.started_at).getTime() + SESSION_TOTAL_LIMIT_MS,
      ).toISOString(),
    };
  }

  async function readMiniSession(
    db: DbExecutor,
    token: string,
    touch: boolean,
  ) {
    const hash = await miniAppTokenHash(token);
    const where = `where token_hash=$1 and ${active}`;
    const [session] = await db.query<Session>(
      touch
        ? `update ${table} set last_activity_at=greatest(now(),last_activity_at) ${where} returning ${projection}`
        : `select ${projection} from ${table} ${where}`,
      [hash, SESSION_TOTAL_LIMIT_MS, SESSION_IDLE_LIMIT_MS],
    );
    if (!session) throw new ApiError("SESSION_EXPIRED");
    return session;
  }

  async function revokeMiniSession(db: DbExecutor, token: string) {
    const hash = await miniAppTokenHash(token);
    await db.query(
      `update ${table} set revoked_at=now() where token_hash=$1 and revoked_at is null`,
      [hash],
    );
  }

  return { startMiniSession, readMiniSession, revokeMiniSession };
}
