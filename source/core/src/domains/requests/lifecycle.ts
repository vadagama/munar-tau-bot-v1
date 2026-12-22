import type { NoticeText } from "../../templates/notice.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { ruleDeadline } from "../registry/time.ts";
import { notifyPerson } from "../registrations/notifications.ts";
import type { RequestRow } from "./access.ts";

export async function log(
  deps: RegistryDeps,
  exec: DbExecutor,
  actor: Actor,
  row: RequestRow,
  action: string,
  from: string | null,
  reason: string | null = null,
  details: Row = {},
): Promise<void> {
  await exec.query(
    "insert into request_log(request_id,from_state,to_state,actor_person_id,actor_role,reason,meta) values ($1,$2,$3,$4,$5,$6,$7::text::jsonb)",
    [
      row.id,
      from,
      row.state,
      actor.person.id,
      actor.assignments.map((a) => a.role).join(",") || "resident",
      reason,
      JSON.stringify({
        action,
        version: row.version,
        ...details,
        emulated_person_id: actor.emulation ? actor.person.id : null,
      }),
    ],
  );
  // Не копировать содержание жалоб/переписки в общий аудит (AUD-02).
  await recordAudit(
    deps,
    exec,
    actor,
    `request.${action}`,
    "request",
    row.id,
    row.kind !== "complaint" && row.building_id ? [row.building_id] : [],
    from ? { state: from } : null,
    { state: row.state, version: row.version },
  );
}
export async function event(
  exec: DbExecutor,
  row: RequestRow,
  type: string,
): Promise<void> {
  await exec.query(
    "insert into outbox(event_type,payload,processed_at) values ($1,$2::text::jsonb,now())",
    [
      type,
      JSON.stringify({
        request_id: row.id,
        version: row.version,
        is_test: row.is_test,
      }),
    ],
  );
}
export async function inform(
  exec: DbExecutor,
  row: RequestRow,
  text: NoticeText,
  key: string,
  includeParticipants = false,
  required = true,
  excludePersonId?: string,
  messageId?: string,
): Promise<void> {
  const people = new Set([row.author_person_id]);
  if (includeParticipants) {
    const rows = await exec.query<{ person_id: string }>(
      `select p.person_id from request_participant p join connection c on c.person_id=p.person_id and c.premises_id=$2 and c.status='active' where p.request_id=$1 and p.role='participant' and p.revoked_at is null`,
      [row.id, row.premises_id],
    );
    rows.forEach((r) => people.add(r.person_id));
  }
  // Актор не получает уведомление о собственном действии — после сбора
  // участников, чтобы исключённый участник не попал обратно.
  if (excludePersonId) people.delete(excludePersonId);
  for (const id of people) {
    await notifyPerson(exec, id, text, `${key}:${id}`, {
      type: required ? "request.required" : "request.status",
      requestId: row.id,
      messageId,
      miniAppRequestAction: required && (row.state === "awaiting_confirmation" || row.state === "need_clarification"),
      audience: "resident",
      important: required,
      isTest: row.is_test,
    });
  }
}
export async function informManagers(
  exec: DbExecutor,
  row: RequestRow,
  text: NoticeText,
  key: string,
  excludePersonId?: string,
  messageId?: string,
): Promise<void> {
  const people = await exec.query<{ person_id: string }>(
    `select distinct a.person_id from staff_assignment a join person n on n.id=a.person_id
 where a.status='active' and n.status='active' and n.is_test=$1 and a.person_id is distinct from $2::uuid
 and a.person_id is distinct from $4::uuid
 and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now())
 and (a.role in ('chairman','root_admin') or ($3<>'chairman' and a.role in ('administrator','deputy')))`,
    [row.is_test,row.complaint_subject_person_id,row.complaint_route ?? "administrator",excludePersonId ?? null],
  );
  for (const p of people) {
    await notifyPerson(exec, p.person_id, text, `${key}:${p.person_id}`, {
      type: "request.staff",
      requestId: row.id,
      messageId,
      audience: "staff",
      isTest: row.is_test,
      bot: "worker",
    });
  }
}
export async function register(
  exec: DbExecutor,
  row: RequestRow,
  attachmentIds?: string[],
): Promise<RequestRow> {
  const year = new Date().getUTCFullYear();
  const [seq] = await exec.query<{ seq: string }>(
    "insert into number_sequence(key,year,seq) values ('request',$1,1) on conflict(key,year) do update set seq=number_sequence.seq+1 returning seq",
    [year],
  );
  const due = await ruleDeadline(exec, "first_response");
  const number = `З-${String(year).slice(-2)}-${
    String(seq!.seq).padStart(5, "0")
  }`;
  const [next] = await exec.query<RequestRow>(
    "update request set state='new',number=$2,first_response_due_at=$3,first_response_start_at=$4,open_at=now(),version=version+1,updated_at=now() where id=$1 returning *",
    [row.id, number, due.due.toISOString(), due.starts.toISOString()],
  );
  await exec.query(
    "insert into timer(rule_version_id,entity_id,stage,due_at) values ($1,$2,'request_first_response',$3) on conflict(entity_id,stage) do nothing",
    [due.id, row.id, due.due.toISOString()],
  );
  const initial = crypto.randomUUID();
  await exec.query(
    "insert into message(id,request_id,channel,author_person_id,text,source) values ($1,$2,'resident',$3,$4,$5)",
    [initial, row.id, row.created_by, row.description, row.source],
  );
  await exec.query(
    "update attachment set owner_type='message',owner_id=$2 where request_id=$1 and owner_type='request' and bucket='resident' and ($3::uuid[] is null or id=any($3))",
    [row.id, initial, attachmentIds ?? null],
  );
  await exec.query(
    "insert into request_participant(request_id,person_id,role,added_by) values ($1,$2,'author',$3)",
    [row.id, row.author_person_id, row.created_by],
  );
  return next!;
}
