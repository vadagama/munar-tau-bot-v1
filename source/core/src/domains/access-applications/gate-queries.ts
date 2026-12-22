import { dashboardPeriod } from "../dashboard/period.ts";
import { requireRequestManager } from "../requests/staff-queries.ts";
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

export const staffManagedApplicationScope = `($2 or a.building_id=any($3::uuid[])
  or (a.kind='gate_opening' and a.building_id is null and $6))`;
export const staffOwnApplicationScope = `(a.assigned_person_id=$4 and
  ((a.kind='gate_opening' and a.building_id is null) or a.building_id=any($5::uuid[])))`;
const staffApplicationScope = `a.is_test=$1 and a.state<>'draft' and
  (${staffManagedApplicationScope} or ${staffOwnApplicationScope})`;

export const applicationBuilding = "coalesce(a.target_building_id, a.building_id)";

export function staffApplicationParams(actor: Actor) {
  const assignments = actor.assignments.filter(a => isGateStaffRole(a.role));
  if (actor.person.status !== "active" || !assignments.length) throw new ApiError("FORBIDDEN");
  const managers = assignments.filter(a => a.role === "administrator" || a.role === "deputy");
  const managed = [...new Set(managers.flatMap(a => a.scopeBuildingIds ?? []))];
  const buildingIds = [...new Set(assignments.flatMap(a => a.scopeBuildingIds ?? []))];
  return [actor.person.isTest, assignments.some(a => a.role === "chairman"),
    managed, actor.person.id, buildingIds, managers.length > 0];
}

export async function applicationAnalytics(exec: DbExecutor, actor: Actor, period: unknown) {
  requireRequestManager(actor);
  const range = dashboardPeriod(period);
  const counts = await exec.query<{ label: string; state: string; count: number }>(
    `select b.label, a.state, count(*)::int as count
       from access_application a
       join jsonb_to_recordset($7::text::jsonb) as b(label text, "from" timestamptz, "to" timestamptz)
         on a.submitted_at >= b."from" and a.submitted_at < b."to"
      where ${staffApplicationScope}
      group by b.label, a.state`,
    [...staffApplicationParams(actor), JSON.stringify(range.buckets)],
  );
  const submitted = new Map<string, number>();
  const states: Record<string, number> = {};
  for (const row of counts) {
    submitted.set(row.label, (submitted.get(row.label) ?? 0) + row.count);
    states[row.state] = (states[row.state] ?? 0) + row.count;
  }
  return { ...range, states, buckets: range.buckets.map(b => ({ ...b, submitted: submitted.get(b.label) ?? 0 })) };
}

export function listStaffApplicationBuildings(exec: DbExecutor, actor: Actor) {
  return exec.query<{ id: string; name: string; code: string }>(
    `select distinct b.id,b.name,b.code from access_application a
       join building_with_address b on b.id=${applicationBuilding}
       where ${staffApplicationScope} order by b.name,b.id`,
    staffApplicationParams(actor),
  );
}

export interface StaffApplicationFilters {
  hour?: number;
  search?: string;
  buildingId?: string;
  state?: string;
  from?: string;
  to?: string;
}

export async function listStaffApplications(
  exec: DbExecutor, actor: Actor, archive: boolean | null, offset = 0, filters: StaffApplicationFilters = {},
) {
  return exec.query<Pick<GateCard, "id" | "number" | "state" | "kind" | "barrier_name" | "reaction_due_at" |
    "variant_name" | "submitted_at" | "assignee_name" | "processing_due_at"> & {
      author_name: string | null; processing_seconds: number | null;
    }>(
    `select a.id,a.number,a.state,a.kind,a.barrier_name,a.reaction_due_at,a.submitted_at,
         coalesce(a.processing_due_at, case when a.kind='entrance_pass' and not a.reserve_escalation then a.reaction_due_at end) as processing_due_at,
         coalesce(a.variant_name,a.kind_name) as variant_name,assignee.full_name as assignee_name,
         author.full_name as author_name,
         case when a.state in ('closed','canceled','rejected') then (
           select extract(epoch from (event.at - a.submitted_at))::double precision
             from audit_log event
             where event.entity_type='access_application' and event.entity_id=a.id
               and event.after->>'state'=a.state and event.before->>'state' is distinct from a.state
               and event.at>=a.submitted_at
             order by event.at desc,event.id desc limit 1
         ) end as processing_seconds
       from access_application a
       left join person assignee on assignee.id=a.assigned_person_id
       left join person author on author.id=a.author_person_id
       where ${staffApplicationScope} and ($7::boolean is null or (a.state in ('closed','canceled','rejected'))=$7)
         and ($8::text is null or strpos(lower(concat_ws(' ',a.number,a.applicant_comment,author.full_name,
           a.variant_name,a.kind_name,a.barrier_name)),lower($8))>0)
         and ($9::uuid is null or ${applicationBuilding}=$9)
         and ($10::text is null or a.state=$10)
         and ($11::date is null or a.submitted_at>=($11::date::timestamp at time zone 'Asia/Almaty'))
         and ($12::date is null or a.submitted_at<(($12::date + 1)::timestamp at time zone 'Asia/Almaty'))
         and ($14::int is null or extract(hour from a.submitted_at at time zone 'Asia/Almaty') between $14 and $14 + 5)
       order by case when a.state='new' and a.reaction_start_at <= now() then 0 else 1 end,
         least(a.processing_due_at,a.reaction_due_at) nulls last,a.submitted_at desc,a.id limit 41 offset $13`,
    [...staffApplicationParams(actor), archive, filters.search ?? null, filters.buildingId ?? null,
      filters.state ?? null, filters.from ?? null, filters.to ?? null, offset, filters.hour ?? null],
  );
}
