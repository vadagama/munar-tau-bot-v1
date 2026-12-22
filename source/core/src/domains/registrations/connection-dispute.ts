import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import type { RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { reviewRegistration } from "./service.ts";

export const disputableConnection = `c.status='active' and c.role<>'owner'
  and c.confirmed_by is not null and c.confirmed_by<>$1 and n.is_test=$2 and p.is_test=$2 and p.status='active'
  and exists(select 1 from connection o where o.person_id=$1 and o.premises_id=p.id and o.status='active' and o.role='owner')
  and not exists(select 1 from registration r where r.connection_id=c.id and r.superseded_by is null and r.state='disputed')`;

async function connectionDisputeCard(
  exec: DbExecutor,
  actor: Actor,
  connectionId: string,
) {
  const [row] = await exec.query<Row>(
    `select c.id, c.premises_id, c.person_id, c.role, c.confirmed_by, n.full_name, n.phone_e164, p.kind, p.number,
            b.code,b.name as building_name, pr.telegram_user_id, coalesce(pr.language,'ru') as language
       from connection c join person n on n.id=c.person_id
       join premises p on p.id=c.premises_id join building b on b.id=p.building_id
       left join profile pr on pr.person_id=n.id and pr.archived_at is null
      where ${disputableConnection} and c.id=$3`,
    [actor.person.id, actor.person.isTest, connectionId],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  return row;
}

/** Привязка по ADR-020 не создаёт анкету. Открываем дело только при возникновении спора. */
export async function disputeResidentConnection(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  reason: string,
) {
  return await deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const link = await connectionDisputeCard(exec, actor, id);
    const [previous] = await exec.query<Row>(
      `select id,version from registration where connection_id=$1 and is_test=$2 and person_id=$3 and premises_id=$4
        and superseded_by is null and state='approved' order by created_at desc,id limit 1`,
      [id, actor.person.isTest, link.person_id, link.premises_id],
    );
    const row = previous ?? (await exec.query<Row>(
      `insert into registration(person_id,premises_id,connection_id,role,source,telegram_user_id,draft,state,
             checker_id,decided_at,is_test)
        values($1,$2,$3,$4,'bot',$5,$6::text::jsonb,'approved',$7,now(),$8)
        returning id,version`,
      [
        link.person_id,
        link.premises_id,
        id,
        link.role,
        link.telegram_user_id ?? null,
        JSON.stringify({
          full_name: link.full_name,
          phone_e164: link.phone_e164,
          language: link.language,
        }),
        link.confirmed_by,
        actor.person.isTest,
      ],
    ))[0];
    if (!row) throw new ApiError("INTERNAL");
    const domain = {
      ...deps,
      db: {
        ...deps.db,
        query: exec.query.bind(exec),
        transaction: <T>(fn: (tx: DbExecutor) => Promise<T>) => fn(exec),
      },
    };
    return await reviewRegistration(domain, actor, String(row.id), "dispute", {
      expected_version: row.version,
      reason,
    }, true);
  });
}
