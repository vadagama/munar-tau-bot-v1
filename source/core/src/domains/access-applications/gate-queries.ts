import { sortAddressRows } from "../../locales/registry.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { ApiError } from "../../errors/api.ts";
import type { ApplicationKind } from "./settings-catalog.ts";
import { canHandleGateApplication, canManageGate, isGateStaffRole } from "./gate-access.ts";
export { canManageGate } from "./gate-access.ts";

export interface GateCard {
  id: string; number: string | null; state: string; version: number; kind: string;
  author_person_id: string; assigned_person_id: string | null; building_id: string | null;
  submitted_at: string | Date | null; assignee_name: string | null;
  barrier_name: string | null; plate_number: string | null; track_url: string | null;
  premises_id: string | null; recipient_person_id: string | null; recipient_name: string | null; entrance: string | null;
  target_building_id?: string | null; target_building_name?: string | null; kind_name?: string | null;
  variant_id?: string | null; variant_name?: string | null; applicant_comment?: string | null;
  barrier_id: string | null; arrival_mode: "scheduled" | "on_arrival" | null;
  expected_arrival_at: string | Date | null; reaction_due_at: string | Date | null;
  processing_due_at?: string | Date | null;
  clarification_state: string | null; cancellation_requested: boolean; result_version: number;
  manager_review_due: boolean;
}

export async function listApplicationPremises(exec: DbExecutor, actor: Actor) {
  return exec.query<{ id: string; label: string }>(
    `select distinct p.id, concat(b.name, ', ',p.number) as label
       from premises p join connection c on c.premises_id=p.id join building_with_address b on b.id=p.building_id
      where c.person_id=$1 and p.is_test=$2 and p.status='active' and c.status='active'
        and (c.start_date is null or c.start_date <= (now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date >= (now() at time zone 'Asia/Almaty')::date)
      order by label,p.id`,
    [actor.person.id, actor.person.isTest],
  ).then(rows => sortAddressRows(rows, "label"));
}

export async function listAssignedApplicationKinds(exec: DbExecutor, actor: Actor) {
  const rows = await exec.query<{ kind: ApplicationKind }>(
    "select kind from access_application_assignment where is_test=$1 order by kind",
    [actor.person.isTest],
  );
  return rows.map(row => row.kind);
}

export async function listOwnApplications(exec: DbExecutor, actor: Actor, offset = 0, archive = false) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return exec.query<Pick<GateCard, "id" | "number" | "state" | "kind" | "variant_name" | "plate_number" |
    "barrier_name" | "target_building_name"> & { created_at: string }>(
    `select a.id,a.number,a.state,a.kind,a.created_at,a.plate_number,coalesce(a.variant_name,a.kind_name) as variant_name,
       coalesce(a.barrier_name,b.name) as barrier_name,target.name as target_building_name
     from access_application a
     left join access_barrier b on b.id=a.barrier_id
     left join building_with_address target on target.id=a.target_building_id
     where a.author_person_id=$1 and a.is_test=$2 and (a.state in ('closed','canceled','rejected'))=$4
     order by case when a.state='draft' then 0 else 1 end,a.created_at desc,a.id limit 9 offset $3`,
    [actor.person.id, actor.person.isTest, offset, archive],
  );
}

export async function requireGateCard(exec: DbExecutor, actor: Actor, id: string, options: { write?: boolean; lock?: boolean } = {}) {
  if (actor.person.status !== "active") throw new ApiError("NOT_FOUND");
  const [card] = await exec.query<GateCard>(
    `select a.id,a.number,a.state,a.version,a.kind,a.author_person_id,a.assigned_person_id,a.building_id,
         coalesce(a.barrier_name,b.name) as barrier_name,a.plate_number,a.track_url,a.expected_arrival_at,
         a.reaction_due_at,
         coalesce(a.processing_due_at, case when a.kind='entrance_pass' and not a.reserve_escalation then a.reaction_due_at end) as processing_due_at,
         a.clarification_state,a.cancellation_requested,a.result_version,a.premises_id,a.recipient_person_id,a.recipient_name,a.entrance,
         a.barrier_id,a.arrival_mode,a.variant_id,coalesce(a.variant_name,a.kind_name) as variant_name,a.applicant_comment,a.target_building_id,
         target.name as target_building_name,a.submitted_at,assignee.full_name as assignee_name,
         exists(select 1 from timer t where t.entity_id=a.id and t.stage='access-application:manager' and t.state='fired')
           as manager_review_due
       from access_application a left join access_barrier b on b.id=a.barrier_id
       left join building_with_address target on target.id=a.target_building_id
       left join person assignee on assignee.id=a.assigned_person_id
       where a.id=$1 and a.is_test=$2
       ${options.lock ? "for update of a" : ""}`,
    [id, actor.person.isTest],
  );
  if (!card) throw new ApiError("NOT_FOUND");
  const owner = card.author_person_id === actor.person.id;
  const staff = card.state !== "draft" && (canManageGate(actor, card.building_id, card.kind === "gate_opening") ||
    (card.assigned_person_id === actor.person.id && canHandleGateApplication(actor, card.building_id, actor.person.isTest, card.kind === "gate_opening")));
  const canUpload = ["draft", "new"].includes(card.state) || card.kind === "entrance_pass" &&
    ["in_work", "rework", "need_clarification"].includes(card.state);
  if ((!owner && (!staff || options.write)) ||
      (options.write && !canUpload)) throw new ApiError("NOT_FOUND");
  return card;
}

export async function listApplicationFiles(exec: DbExecutor, actor: Actor, id: string) {
  await requireGateCard(exec, actor, id);
  return exec.query<{ id: string; filename: string; status: string; mime: string }>(
    `select id,filename,status,mime from attachment where owner_type='access_application' and owner_id=$1
      and discarded_at is null order by id`, [id],
  );
}

export async function listApplicationMessages(exec: DbExecutor, actor: Actor, id: string, limit = 50, offset = 0) {
  await requireGateCard(exec, actor, id);
  return exec.query<{ id: string; action: string; text: string; created_at: string; author_name: string;
    gate_outcome: string | null; gate_opened_at: string | null }>(
    `select m.id,m.action,m.text,m.created_at,p.full_name as author_name,m.gate_outcome,m.gate_opened_at
       from access_application_message m join person p on p.id=m.author_person_id
      where m.application_id=$1 order by m.created_at desc,m.id desc limit $2 offset $3`, [id, limit, offset],
  );
}

export async function listStaffApplications(exec: DbExecutor, actor: Actor, archive: boolean, offset = 0) {
  const assignments = actor.assignments.filter(a => isGateStaffRole(a.role));
  if (actor.person.status !== "active" || !assignments.length) throw new ApiError("FORBIDDEN");
  const all = assignments.some(a => a.role === "chairman");
  const buildingIds = [...new Set(assignments.flatMap(a => a.scopeBuildingIds ?? []))];
  const managed = [...new Set(assignments
    .filter(a => ["administrator", "deputy"].includes(a.role)).flatMap(a => a.scopeBuildingIds ?? []))];
  return exec.query<Pick<GateCard, "id" | "number" | "state" | "kind" | "barrier_name" | "reaction_due_at" |
    "variant_name" | "submitted_at" | "assignee_name" | "processing_due_at">>(
    `select a.id,a.number,a.state,a.kind,a.barrier_name,a.reaction_due_at,a.submitted_at,
         coalesce(a.processing_due_at, case when a.kind='entrance_pass' and not a.reserve_escalation then a.reaction_due_at end) as processing_due_at,
         coalesce(a.variant_name,a.kind_name) as variant_name,assignee.full_name as assignee_name
       from access_application a left join person assignee on assignee.id=a.assigned_person_id
       where a.is_test=$1 and a.state<>'draft' and
         (a.state in ('closed','canceled','rejected'))=$2 and
         ($3 or a.building_id=any($4::uuid[]) or (a.kind='gate_opening' and a.building_id is null and $8)
           or (a.assigned_person_id=$5 and ((a.kind='gate_opening' and a.building_id is null) or a.building_id=any($6::uuid[]))))
       order by case when a.state='new' and a.reaction_start_at <= now() then 0 else 1 end,
         least(a.processing_due_at,a.reaction_due_at) nulls last,a.submitted_at desc,a.id limit 41 offset $7`,
    [actor.person.isTest, archive, all, managed, actor.person.id, buildingIds, offset,
      assignments.some(a => a.role === "administrator" || a.role === "deputy")],
  );
}
