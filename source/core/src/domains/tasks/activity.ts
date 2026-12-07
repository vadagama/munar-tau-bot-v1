import type { DbExecutor } from "../../db/client.ts";
import type { Row } from "../registry/validation.ts";

/** Вызывающий ограничивает идентификаторы доступными заданиями. */
export async function readTaskActivity(exec: DbExecutor, taskIds: string[], reportAuthor?: string) {
  if (!taskIds.length) return { log: [], reports: [] };
  const log = await exec.query<Row>(
    `select l.*, p.full_name as actor_name
     from task_log l left join person p on p.id=l.actor_person_id
     where l.task_id=any($1::uuid[]) order by l.id`,
    [taskIds],
  );
  const reports = await exec.query<Row>(
    `select r.*, p.full_name as author_name, coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'filename', a.filename, 'mime', a.mime) order by a.created_at, a.id)
      from attachment a
      where a.task_report_id=r.id and a.status='complete' and a.discarded_at is null
    ), '[]'::jsonb) as attachments
    from task_report r left join person p on p.id=r.created_by
    where r.task_id=any($1::uuid[]) and ($2::uuid is null or r.created_by=$2) order by r.version`,
    [taskIds, reportAuthor ?? null],
  );
  return { log, reports };
}
