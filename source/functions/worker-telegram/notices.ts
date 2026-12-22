import { requireGateCard } from "../../core/src/domains/access-applications/gate-queries.ts";
import { requireRequest } from "../../core/src/domains/requests/access.ts";
import { requireTask } from "../../core/src/domains/tasks/access.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import type { Actor } from "../../core/src/pdp/types.ts";
import type { ApiDeps } from "../api/deps.ts";
import { canOpenRequests } from "./access.ts";

type Notice = {
  id: string;
  created_at: string;
  request_id: string | null;
  task_id: string | null;
  application_id: string | null;
};
export async function listWorkerNotices(deps: ApiDeps, actor: Actor) {
  const rows = await deps.db.query<Notice>(
    `select id,created_at,request_id,task_id,event_ref->>'accessApplicationId' as application_id
       from notification where recipient_person_id=$1 and is_test=$2 and bot='worker'
       and (request_id is not null or task_id is not null or event_ref ? 'accessApplicationId')
       and coalesce(dedup_key,'') !~ ':part:[0-9]+$'
       order by created_at desc,id desc limit 60`,
    [actor.person.id, actor.person.isTest],
  );
  const items = await Promise.all(rows.map(async (row) => {
    try {
      const { id, created_at } = row;
      if (row.task_id) {
        const card = await requireTask(deps.db, actor, row.task_id);
        return {
          id,
          created_at,
          section: "tasks",
          target: card.id,
          number: card.number,
        };
      }
      if (row.application_id) {
        const card = await requireGateCard(deps.db, actor, row.application_id);
        return {
          id,
          created_at,
          section: "applications",
          target: card.id,
          number: card.number,
        };
      }
      if (row.request_id && canOpenRequests(actor)) {
        const card = await requireRequest(deps.db, actor, row.request_id);
        return {
          id,
          created_at,
          section: "requests",
          target: card.id,
          number: card.number,
        };
      }
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        !["FORBIDDEN", "NOT_FOUND"].includes(error.code)
      ) throw error;
    }
    return null;
  }));
  return { items: items.filter((item) => item !== null) };
}
