import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { SqlAdminRepo } from "../admin/repo.ts";
import { buildActorForProfile } from "../admin/actor-service.ts";

export async function recipientActor(
  exec: DbExecutor,
  personId: string,
): Promise<Actor | null> {
  const [row] = await exec.query<{ id: string }>(
    "select p.id from profile p join person n on n.id=p.person_id where p.person_id=$1 and p.archived_at is null and n.status='active'",
    [personId],
  );
  if (!row) return null;
  const repo = new SqlAdminRepo(),
    profile = await repo.getProfile(exec, row.id);
  return profile ? buildActorForProfile(repo, exec, profile, new Date()) : null;
}
