import type { DbExecutor } from "../../core/src/db/client.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { SESSION_IDLE_LIMIT_MS } from "../../core/src/pdp/actor.ts";

interface LaunchSession {
  id: string;
  telegram_id: string;
  started_at: string;
  last_activity_at: string;
  expires_at: string;
  revoked_before: string | null;
}

export async function activeSession(exec: DbExecutor, tokenHash: string): Promise<LaunchSession> {
  const [row] = await exec.query<LaunchSession>(
    `select s.id,s.telegram_user_id::text as telegram_id,s.started_at,s.last_activity_at,
            s.started_at + interval '12 hours' as expires_at, l.revoked_before
       from resident_telegram_session s
       left join resident_registration_limit l on l.telegram_user_id=s.telegram_user_id
      where s.token_hash=$1 and s.revoked_at is null
        and s.started_at > now() - interval '12 hours'
        and s.last_activity_at > now() - $2::double precision * interval '1 millisecond'
        and (s.profile_id is null or exists (
          select 1 from profile p where p.id=s.profile_id and p.telegram_user_id=s.telegram_user_id
            and p.archived_at is null and not p.is_test
        ))
        and (l.revoked_before is null or s.started_at > l.revoked_before)`,
    [tokenHash, SESSION_IDLE_LIMIT_MS],
  );
  if (!row) throw new ApiError("SESSION_EXPIRED");
  return row;
}
