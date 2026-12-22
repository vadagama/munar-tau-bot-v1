import { formatPremisesAddress } from "../../locales/registry.ts";
import { readTaskActivity } from "../tasks/activity.ts";
import type { Actor } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { invalid, jsonValue, type Row } from "../registry/validation.ts";
import { isManager, type RequestRow, requireRequest } from "./access.ts";

export async function listRequests(
  deps: RegistryDeps,
  actor: Actor,
  filter: Row = {},
  personalOnly = false,
): Promise<Row[]> {
  // Серверная область в SQL до пагинации; поиск по доступному обращению и его автору.
  // states — массив состояний (например, только активные или только закрытые);
  // limit — максимум строк (по умолчанию 100), например для проверки «есть ли архив».
  let offset = 0;
  if (filter.cursor) {
    try {
      offset = Number(atob(String(filter.cursor)));
    } catch {
      invalid("Некорректный курсор");
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      invalid("Некорректный курсор");
    }
  }
  const chairman = actor.assignments.some((a) => a.role === "chairman");
  const scope = actor.assignments.filter((a) =>
    ["administrator", "deputy"].includes(a.role)
  ).flatMap((a) => a.scopeBuildingIds ?? []);
  const rows = await deps.db.query<RequestRow>(
    `select r.*,initiator.full_name as author_name from request r
 left join person initiator on initiator.id=r.author_person_id and initiator.is_test=r.is_test
 where r.is_test=$1 and
 (r.author_person_id=$2 or (not $14::boolean and r.state<>'draft' and (r.complaint_subject_person_id is distinct from $2::uuid) and ($3 or (r.complaint_route<>'chairman' and (r.building_id is null or r.building_id=any($4::uuid[]))))) or
 (r.state<>'draft' and exists(select 1 from request_participant p join connection c on c.person_id=p.person_id and c.premises_id=r.premises_id and c.status='active' where p.request_id=r.id and p.person_id=$2 and p.role='participant' and p.revoked_at is null)))
 and ($5::text is null or r.state=$5) and ($6::text is null or r.number ilike '%'||$6||'%' or r.description ilike '%'||$6||'%' or r.location_text ilike '%'||$6||'%' or initiator.full_name ilike '%'||$6||'%' or exists(select 1 from message m where m.request_id=r.id and m.channel='resident' and m.restricted_at is null and m.text ilike '%'||$6||'%'))
 and ($7::uuid is null or r.premises_id=$7) and ($8::timestamptz is null or r.created_at>=$8) and ($9::timestamptz is null or r.created_at<=$9)
 and ($11::uuid is null or r.building_id=$11)
 and ($12::text[] is null or r.state=any($12))
 and ($15::text is null or r.kind=$15)
 order by case when r.state in ('need_clarification','awaiting_confirmation') then 0 else 1 end,r.created_at desc,r.id desc limit $13 offset $10`,
    [
      actor.person.isTest,
      actor.person.id,
      chairman,
      scope,
      filter.state ?? null,
      filter.search ?? null,
      filter.premises_id ?? null,
      filter.from ?? null,
      filter.to ?? null,
      offset,
      filter.building_id ?? null,
      filter.states ?? null,
      filter.limit ?? 100,
      personalOnly,
      filter.kind ?? null,
    ],
  );
  return Promise.all(rows.map((r) => publicRequest(deps.db, actor, r)));
}
export async function publicRequest(
  exec: DbExecutor,
  actor: Actor,
  row: RequestRow,
): Promise<Row> {
  if (await isManager(exec, actor, row)) return { ...row, can_manage: true };
  // Служебные поля не раскрываются автору/участникам.
  const {
    complaint_subject_person_id: _subject,
    cancel_request: cancel,
    appeal_by_chairman: appeal,
    ...rest
  } = row;
  void _subject;
  return {
    ...rest,
    cancel_request: cancel ? { pending: true } : null,
    appeal_pending: !!appeal,
    can_manage: false,
  };
}
export async function getRequest(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    const row = await requireRequest(exec, actor, id);
    const [place] = await exec.query<
      { building_name: string | null; premises_kind: string | null; premises_number: string | null; active_author: boolean; is_apartment: boolean; author_name: string | null }
    >(
      `select
      (select full_name from person where id=$3) author_name,
      (select coalesce(nullif(name,''),code) from building_with_address where id=$1) building_name,
      (select kind from premises where id=$2) premises_kind,
      (select number from premises where id=$2) premises_number,
      case when $2::uuid is null then exists(select 1 from profile pr join person n on n.id=pr.person_id where pr.person_id=$3 and pr.archived_at is null and n.status='active') else exists(select 1 from connection where person_id=$3 and status='active' and premises_id=$2) end active_author,exists(select 1 from premises where id=$2 and kind='apartment') is_apartment`,
      [row.building_id, row.premises_id, row.author_person_id],
    );
    row.author_name = place?.author_name ?? null;
    row.place_label = formatPremisesAddress(place?.building_name, place?.premises_kind, place?.premises_number) || row.location_text || "Общая территория";
    row.can_act_as_author = row.author_person_id === actor.person.id &&
      !!place?.active_author;
    row.can_share = row.can_act_as_author && row.premises_id !== null &&
      place?.is_apartment &&
      row.state !== "draft";
    const manager = await isManager(exec, actor, row);
    row.can_comment = manager ||
      (!!place?.active_author && row.state !== "draft");
    const messages = await exec.query(
      `select m.id,m.channel,m.author_person_id,author.full_name as author_name,m.text,m.reply_to,m.corrects_message_id,m.restricted_at,m.created_at,
      case when m.author_person_id = r.author_person_id then 'author'
           when exists(select 1 from staff_assignment s where s.person_id = m.author_person_id and s.status = 'active') then 'staff'
           else 'participant' end as author_kind
      from message m join request r on r.id = m.request_id left join person author on author.id=m.author_person_id
      where m.request_id=$1 and ($2 or (m.channel='resident' and m.restricted_at is null)) order by m.created_at,m.id`,
      [id, manager],
    );
    const attachments = await exec.query(
      `select a.id,a.owner_type,a.owner_id,a.filename,a.size_bytes,a.mime,a.status,a.bucket from attachment a where request_id=$1 and (a.owner_type='message' or a.uploaded_by=$3) and ($2 or (bucket='resident' and (owner_type='request' or exists(select 1 from message m where m.id=a.owner_id and m.restricted_at is null)))) order by created_at`,
      [id, manager, actor.person.id],
    );
    const participants = await exec.query(
      "select person_id,role,revoked_at from request_participant where request_id=$1",
      [id],
    );
    const [confirmation] = await exec.query(
      "select version,payload,sent_at,confirmed_at from request_confirmation where request_id=$1 and version=$2",
      [id, row.confirmation_version],
    );
    const [rating] = await exec.query(
      "select value,comment,withdrawn_at from rating where request_id=$1",
      [id],
    );
    const logs = await exec.query(
      `select l.id,l.from_state,l.to_state,l.actor_person_id,l.at,case when $2 then p.full_name else null end as actor_name,
         case when $2 then l.reason else null end as reason,case when $2 then l.meta else '{}'::jsonb end as meta
         from request_log l left join person p on p.id=l.actor_person_id where l.request_id=$1 order by l.at,l.id`,
      [id, manager],
    );
    const tasks = manager ? await exec.query<{ id: string; is_test: boolean } & Row>(
      `select t.id,t.number,t.title,t.instruction,t.template_id,t.state,t.due_at,t.created_at,t.is_test,
         t.assignee_person_id,a.full_name as assignee_name,p.full_name as creator_name
       from task t left join person a on a.id=t.assignee_person_id left join person p on p.id=t.created_by
       where t.request_id=$1 order by t.created_at,t.id`, [id],
    ) : [];
    const activityIds = new Set(tasks.filter(task => row.building_id === null ? task.is_test === actor.person.isTest : can(actor, "task.manage", {
      taskAccess: { buildingIds: row.building_id ? [row.building_id] : [], assigneeId: null, isTest: task.is_test },
    }).allow).map(task => task.id));
    const taskActivity = await readTaskActivity(exec, [...activityIds]);
    const confirmationPayload = confirmation ? { ...jsonValue<Row>(confirmation.payload) } : null;
    if (!manager && confirmationPayload) delete confirmationPayload.selected_task_report_id;
    return {
      ...await publicRequest(exec, actor, row),
      ...(manager ? {
        tasks: tasks.map(({ is_test: _isTest, ...task }) => activityIds.has(task.id) ? {
          ...task,
          log: taskActivity.log.filter(entry => entry.task_id === task.id),
          reports: taskActivity.reports.filter(report => report.task_id === task.id),
        } : task),
        delivery_failures: await exec.query(
        "select n.id,n.last_error,f.state as followup_state from notification n left join notification_followup f on f.notification_id=n.id where n.request_id=$1 and n.state='failed' and n.is_test=$2 order by n.created_at desc limit 50", [id,actor.person.isTest],
      ) } : {}),
      messages,
      attachments,
      participants,
      confirmation: confirmation
        ? { ...confirmation, payload: confirmationPayload }
        : null,
      rating: rating ?? null,
      log: logs.map((l) => ({ ...l, meta: jsonValue(l.meta) })),
    };
  });
}
