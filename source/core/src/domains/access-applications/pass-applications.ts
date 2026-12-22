import { sortAddressRows } from "../../locales/registry.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { enqueueNoticeBatch } from "../notifications/outbox.ts";
import { recipientActor } from "../notifications/recipient.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { ruleDeadline } from "../registry/time.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { checkVersion } from "../requests/fsm.ts";
import { idempotent } from "../../db/idempotency.ts";
import { allocateApplicationNumber } from "./app-number.ts";
import { canHandleGateApplication } from "./gate-access.ts";
import { requireGatePremises, type DraftEdit } from "./gate-drafts.ts";
import { parseGateId } from "./gate-input.ts";
import { loadVariant, validateVariantObjects, variantField } from "./application-variants.ts";
import { fixedReactionDeadline, getApplicationKindSettings } from "./fixed-kind-settings.ts";
import { APPLICATION_PROCESSING_RULES } from "./settings-catalog.ts";
import { listAssignedApplicationKinds, requireGateCard } from "./gate-queries.ts";

export type PassKind = "permanent_vehicle" | "parking_access" | "entrance_pass" | "cleaning";
export function passKind(value: unknown): PassKind {
  if (value === "permanent_vehicle" || value === "parking_access" || value === "entrance_pass" || value === "cleaning") return value;
  invalid("Выберите вид заявки");
}

export async function listPassKinds(exec: DbExecutor, actor: Actor) {
  const kinds = await listAssignedApplicationKinds(exec, actor);
  return [...new Set<PassKind>([...kinds.filter(kind => kind !== "gate_opening"), "cleaning"])];
}

export async function listPassPremises(exec: DbExecutor, actor: Actor, kind: PassKind) {
  return exec.query<{ id: string; label: string; entrance: number | null }>(
    `select distinct p.id,concat(b.name, ', ',p.number) as label,p.entrance
       from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id
      where c.person_id=$1 and p.is_test=$2 and p.status='active' and c.status='active'
        and c.role='owner' and ($3<>'parking_access' or p.kind='parking_slot')
        and ($3<>'entrance_pass' or p.kind in ('apartment','commercial'))
        and (c.start_date is null or c.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date>=(now() at time zone 'Asia/Almaty')::date)
      order by label,p.id`, [actor.person.id, actor.person.isTest, kind],
  ).then(rows => sortAddressRows(rows, "label"));
}

export async function listPassBuildings(exec: DbExecutor, actor: Actor, kind: "entrance_pass" | "cleaning") {
  if (kind === "cleaning") return exec.query<{ id: string; label: string }>(
    "select id,name as label from building_with_address order by name,id",
  ).then(rows => sortAddressRows(rows, "label"));
  return exec.query<{ id: string; label: string }>(
    `select distinct b.id,b.name as label from building_with_address b join premises p on p.building_id=b.id
      join connection c on c.premises_id=p.id
      where p.status='active' and p.is_test=$2 and c.person_id=$1 and c.role='owner' and c.status='active'
        and (c.start_date is null or c.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date>=(now() at time zone 'Asia/Almaty')::date)
      order by label,b.id`, [actor.person.id, actor.person.isTest],
  ).then(rows => sortAddressRows(rows, "label"));
}

export async function listPassRecipients(exec: DbExecutor, actor: Actor, targetId: string, kind: PassKind, byBuilding = false) {
  if (kind === "cleaning") return [];
  const targets = byBuilding ? await listPassBuildings(exec, actor, "entrance_pass") : await listPassPremises(exec, actor, kind);
  if (!targets.some(item => item.id === targetId)) throw new ApiError("NOT_FOUND");
  const related = await exec.query<{ id: string; full_name: string }>(
    `select distinct n.id,n.full_name from connection c join person n on n.id=c.person_id
      join premises p on p.id=c.premises_id join connection owner on owner.premises_id=p.id
      where owner.person_id=$3 and owner.role='owner' and owner.status='active'
        and p.status='active' and p.is_test=$2 and n.status='active' and n.is_test=$2 and c.status='active'
        and ($5='parking_access' or (case when $4 then p.building_id=$1 else p.id=$1 end))
        and (c.start_date is null or c.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date>=(now() at time zone 'Asia/Almaty')::date)
        and (owner.start_date is null or owner.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (owner.end_date is null or owner.end_date>=(now() at time zone 'Asia/Almaty')::date)
      order by n.full_name,n.id`, [targetId, actor.person.isTest, actor.person.id, byBuilding, kind],
  );
  return [{ id: actor.person.id, full_name: actor.person.fullName }, ...related.filter(item => item.id !== actor.person.id)];
}

async function validatePassParties(exec: DbExecutor, actor: Actor, kind: PassKind, premisesId: string | null,
  targetBuildingId: string | null, recipientId: string | null, at: Date | null = null) {
  if (kind === "cleaning" || kind === "entrance_pass" && targetBuildingId) {
    const building = (await listPassBuildings(exec, actor, kind)).find(item => item.id === targetBuildingId);
    if (!building) throw new ApiError("FORBIDDEN", "Выберите доступное здание");
    const recipient = kind === "entrance_pass"
      ? (await listPassRecipients(exec, actor, building.id, kind, true)).find(item => item.id === recipientId)
      : null;
    if (kind === "entrance_pass" && !recipient) invalid("Получатель не связан с помещениями собственника в этом здании");
    return { premises: null, recipient, buildingId: building.id };
  }
  const premises = (await listPassPremises(exec, actor, kind)).find(p => p.id === premisesId);
  if (!premises) throw new ApiError("FORBIDDEN", "Нужна действующая связь собственника с помещением");
  const recipient = kind === "parking_access" && !recipientId ? null :
    (await listPassRecipients(exec, actor, premises.id, kind)).find(r => r.id === recipientId);
  if (!recipient && (kind !== "parking_access" || recipientId)) invalid("Получатель не связан с помещениями собственника");
  const { building_id: buildingId } = await requireGatePremises(exec, actor, premises.id, at);
  return { premises, recipient, buildingId };
}

async function passBarrier(exec: DbExecutor, id: string | null) {
  if (!id) invalid("Выберите шлагбаум");
  const [barrier] = await exec.query<{ name: string }>(
    "select name from access_barrier where id=$1 and kind='barrier' and active for share", [id],
  );
  if (!barrier) invalid("Шлагбаум недоступен");
  return barrier;
}

function cleaningDescription(raw: unknown) {
  if (raw == null) return null;
  if (typeof raw !== "string" || raw.length > 10000) invalid("Описание уборки должно быть не длиннее 10 000 символов");
  return raw.trim() || null;
}

export async function createPassDraft(deps: RegistryDeps, actor: Actor, input: Row, key: unknown, edit?: DraftEdit) {
  const kind = passKind(input.kind);
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  const targetBuildingId = kind === "cleaning" || kind === "entrance_pass" && input.target_building_id
    ? parseGateId(input.target_building_id, "Выберите здание") : null;
  const premisesId = targetBuildingId ? null : parseGateId(input.premises_id, "Выберите помещение");
  const recipientId = kind === "cleaning" ? null :
    parseGateId(input.recipient_person_id ?? actor.person.id, "Выберите получателя");
  const plate = kind === "entrance_pass" || kind === "cleaning" ? null : text(input, "plate_number");
  const barrierId = kind === "permanent_vehicle" && !input.variant_id ? parseGateId(input.barrier_id, "Выберите шлагбаум") : null;
  const description = kind === "cleaning" ? cleaningDescription(input.applicant_comment) : null;
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.pass.draft", key,
      { kind, premisesId, recipientId, plate, entrance: input.entrance, edit,
        ...(targetBuildingId ? { targetBuildingId } : {}), ...(barrierId ? { barrierId } : {}), ...(description ? { description } : {}),
        ...(input.variant_id ? { variant_id: input.variant_id, applicant_comment: input.applicant_comment } : {}) }, async () => {
        const { premises, recipient, buildingId: building_id } = await validatePassParties(exec, actor, kind, premisesId, targetBuildingId, recipientId);
        const variant = await loadVariant(exec, actor, input.variant_id, kind, true);
        if (!variant && !(await listPassKinds(exec, actor)).includes(kind)) invalid("Вид заявки ещё не настроен");
        if (barrierId) await passBarrier(exec, barrierId);
        const entrance = kind === "entrance_pass" ? targetBuildingId ? null : premises?.entrance?.toString() ?? text(input, "entrance") : null;
        if (variant) validateVariantObjects(variant, premises?.id ?? "", building_id);
        const comment = variant ? variantField(input.applicant_comment, variant.comment_mode, "Комментарий") : description;
        if (edit) {
          const previous = await requireGateCard(exec, actor, edit.id, { write: true, lock: true });
          if (previous.state !== "draft" || previous.kind !== kind) throw new ApiError("INVALID_TRANSITION");
          checkVersion(previous.version, edit.version);
          if ((previous.variant_id ?? null) !== (variant?.id ?? null)) throw new ApiError("INVALID_TRANSITION");
          if (kind === "entrance_pass" && previous.recipient_person_id !== recipientId) await exec.query(
            "update attachment set discarded_at=clock_timestamp() where access_application_id=$1 and discarded_at is null", [edit.id],
          );
          const [saved] = await exec.query<{ id: string; version: number }>(
            `update access_application set premises_id=$2,plate_number=$3,recipient_person_id=$4,
              recipient_name=$5,entrance=$6,variant_name=$7,applicant_comment=$8,barrier_id=$9,target_building_id=$10,version=version+1 where id=$1 returning id,version`,
            [edit.id, premises?.id ?? null, plate, recipientId, recipient?.full_name ?? null, entrance, variant?.name ?? null, comment, barrierId, targetBuildingId],
          );
          await recordAudit(deps, exec, actor, "access_application.draft.edit", "access_application",
            edit.id, [building_id], { version: previous.version }, { version: previous.version + 1 });
          return saved!;
        }
        const [draft] = await exec.query<{ id: string; version: number }>(
          `insert into access_application(kind,author_person_id,premises_id,is_test,plate_number,recipient_person_id,recipient_name,entrance,variant_id,variant_name,applicant_comment,barrier_id,target_building_id)
           values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id,version`,
          [kind, actor.person.id, premises?.id ?? null, actor.person.isTest, plate, recipientId, recipient?.full_name ?? null, entrance, variant?.id ?? null, variant?.name ?? null, comment, barrierId, targetBuildingId],
        );
        await recordAudit(deps, exec, actor, "access_application.draft.create", "access_application",
          draft!.id, [building_id], null, { kind, state: "draft" });
        return draft!;
      });
  });
}

export async function submitPassDraft(deps: RegistryDeps, actor: Actor, id: string, version: unknown, key: unknown) {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.pass.submit", key, { id, version }, async () => {
      const card = await requireGateCard(exec, actor, id, { write: true, lock: true });
      checkVersion(card.version, version);
      if (card.state !== "draft") throw new ApiError("INVALID_TRANSITION");
      const kind = passKind(card.kind);
      const [clock] = await exec.query<{ at: Date | string }>("select clock_timestamp() as at");
      const now = new Date(clock!.at);
      const { premises, recipient, buildingId: building_id } =
        await validatePassParties(exec, actor, kind, card.premises_id, card.target_building_id ?? null, card.recipient_person_id, now);
      const barrier = kind === "permanent_vehicle" && !card.variant_id ? await passBarrier(exec, card.barrier_id) : null;
      if (kind === "entrance_pass") {
        const [photo] = await exec.query(
          "select id from attachment where access_application_id=$1 and discarded_at is null limit 1", [id],
        );
        if (!photo) invalid("Приложите фотографию получателя");
      }
      const variant = await loadVariant(exec, actor, card.variant_id, kind, true);
      if (variant) validateVariantObjects(variant, premises?.id ?? "", building_id);
      const comment = variant ? variantField(card.applicant_comment, variant.comment_mode, "Комментарий") : card.applicant_comment ?? null;
      const settings = variant ? undefined : await getApplicationKindSettings(exec, kind);
      const [assignment] = variant ? [variant] : await exec.query<{ person_id: string; reserve_person_id: string | null }>(
        "select person_id,reserve_person_id from access_application_assignment where kind=$1 and is_test=$2 for share",
        [kind, actor.person.isTest],
      );
      if (!assignment || !canHandleGateApplication(await recipientActor(exec, assignment.person_id), building_id, actor.person.isTest)) {
        invalid("Для этого вида нет действующего исполнителя");
      }
      const seconds = variant?.reaction_minutes ? variant.reaction_minutes * 60 : settings?.reaction_seconds;
      if ((variant || seconds != null) && (!assignment.reserve_person_id ||
          !canHandleGateApplication(await recipientActor(exec, assignment.reserve_person_id), building_id, actor.person.isTest))) {
        invalid("Проверьте полномочия резервного дежурного");
      }
      const reaction = seconds != null ? fixedReactionDeadline(now, seconds) : null;
      const processing = await ruleDeadline(exec, APPLICATION_PROCESSING_RULES[kind], now);
      const number = await allocateApplicationNumber(exec, now, actor.person.isTest);
      await exec.query(
        `update access_application set state='new',number=$2,building_id=$3,recipient_name=$4,assigned_person_id=$5,
          rule_version_id=$6,submitted_at=$7,reaction_start_at=$8,reaction_due_at=$9,
          reserve_person_id=$10,reserve_escalation=$11,applicant_comment=$12,variant_name=$13,barrier_name=$14,kind_name=$15,
          processing_rule_version_id=$16,processing_due_at=$17,version=version+1 where id=$1`,
        [id, number, building_id, recipient?.full_name ?? null, assignment.person_id, reaction?.id ?? null,
          now.toISOString(), reaction?.starts.toISOString() ?? null, reaction?.due.toISOString() ?? null,
          assignment.reserve_person_id, seconds != null, comment, variant?.name ?? null, barrier?.name ?? null, settings?.name ?? null,
          processing.id, processing.due.toISOString()],
      );
      await recordAudit(deps, exec, actor, "access_application.submit", "access_application", id, [building_id],
        { state: "draft" }, { state: "new", kind, assigned_person_id: assignment.person_id });
      const notice = { type: "access_application", isTest: actor.person.isTest, accessApplicationId: id, vars: { number } } as const;
      await enqueueNoticeBatch(exec, [
        { ...notice, personId: actor.person.id, key: `access-application:${id}:submitted`, audience: "resident",
          template: "notices.access_application.pass_submitted" },
        { ...notice, personId: assignment.person_id, key: `access-application:${id}:assigned`, audience: "staff",
          bot: "worker", template: "notices.access_application.pass_assigned" },
      ]);
      return { id, number, state: "new", version: card.version + 1 };
    });
  });
}
