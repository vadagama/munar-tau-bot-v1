import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { enqueueNoticeBatch, recipientActor } from "../notifications/service.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { ruleDeadline } from "../registry/time.ts";
import { invalid, text, type Row } from "../registry/validation.ts";
import { checkVersion } from "../requests/fsm.ts";
import { idempotent } from "../requests/service.ts";
import { allocateApplicationNumber } from "./app-number.ts";
import { canHandleGateApplication } from "./gate-access.ts";
import { requireGatePremises, type DraftEdit } from "./gate-drafts.ts";
import { parseGateId } from "./gate-input.ts";
import { loadVariant, validateVariantObjects, variantField } from "./application-variants.ts";
import { requireGateCard } from "./gate-queries.ts";

export type PassKind = "permanent_vehicle" | "parking_access" | "entrance_pass";
export function passKind(value: unknown): PassKind {
  if (value === "permanent_vehicle" || value === "parking_access" || value === "entrance_pass") return value;
  invalid("Выберите вид заявки");
}

export async function listPassKinds(exec: DbExecutor, actor: Actor) {
  const rows = await exec.query<{ kind: PassKind }>(
    "select kind from access_application_assignment where is_test=$1 and kind<>'gate_opening' order by kind", [actor.person.isTest],
  );
  return rows.map(row => row.kind);
}

export async function listPassPremises(exec: DbExecutor, actor: Actor, kind: PassKind) {
  return exec.query<{ id: string; label: string; entrance: number | null }>(
    `select distinct p.id,concat(b.name, ', ',p.number) as label,p.entrance
       from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id
      where c.person_id=$1 and p.is_test=$2 and p.status='active' and c.status='active'
        and (case when $3='parking_access' then p.kind='parking_slot' else c.role='owner' end)
        and ($3<>'entrance_pass' or p.kind in ('apartment','commercial'))
        and (c.start_date is null or c.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date>=(now() at time zone 'Asia/Almaty')::date)
      order by label,p.id`, [actor.person.id, actor.person.isTest, kind],
  );
}

export async function listPassRecipients(exec: DbExecutor, actor: Actor, premisesId: string, kind: PassKind) {
  if (kind === "parking_access" || !(await listPassPremises(exec, actor, kind)).some(p => p.id === premisesId)) {
    throw new ApiError("NOT_FOUND");
  }
  return exec.query<{ id: string; full_name: string }>(
    `select distinct n.id,n.full_name from connection c join person n on n.id=c.person_id
      where c.premises_id=$1 and n.status='active' and n.is_test=$2 and c.status='active'
        and (c.start_date is null or c.start_date<=(now() at time zone 'Asia/Almaty')::date)
        and (c.end_date is null or c.end_date>=(now() at time zone 'Asia/Almaty')::date)
      order by n.full_name,n.id`, [premisesId, actor.person.isTest],
  );
}

async function validatePassParties(exec: DbExecutor, actor: Actor, kind: PassKind, premisesId: string | null, recipientId: string | null) {
  const premises = (await listPassPremises(exec, actor, kind)).find(p => p.id === premisesId);
  if (!premises) throw new ApiError("FORBIDDEN", "Нужна подтверждённая связь с выбранным помещением");
  if (kind === "parking_access") return { premises, recipient: null };
  const recipient = (await listPassRecipients(exec, actor, premises.id, kind)).find(r => r.id === recipientId);
  if (!recipient) throw new ApiError("FORBIDDEN", "У получателя должна быть подтверждённая связь с выбранным помещением");
  return { premises, recipient };
}

export async function createPassDraft(deps: RegistryDeps, actor: Actor, input: Row, key: unknown, edit?: DraftEdit) {
  const kind = passKind(input.kind);
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  const premisesId = parseGateId(input.premises_id, "Выберите помещение");
  const recipientId = kind === "parking_access" ? null :
    parseGateId(input.recipient_person_id ?? actor.person.id, "Выберите получателя");
  const plate = kind === "entrance_pass" ? null : text(input, "plate_number");
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.pass.draft", key,
      { kind, premisesId, recipientId, plate, entrance: input.entrance, edit,
        ...(input.variant_id ? { variant_id: input.variant_id, applicant_comment: input.applicant_comment } : {}) }, async () => {
        const { premises, recipient } = await validatePassParties(exec, actor, kind, premisesId, recipientId);
        const variant = await loadVariant(exec, actor, input.variant_id, kind, true);
        if (!variant && !(await listPassKinds(exec, actor)).includes(kind)) invalid("Вид заявки ещё не настроен");
        const entrance = kind === "entrance_pass" ? premises.entrance?.toString() ?? text(input, "entrance") : null;
        const { building_id } = await requireGatePremises(exec, actor, premises.id);
        if (variant) validateVariantObjects(variant, premises.id, building_id);
        const comment = variant ? variantField(input.applicant_comment, variant.comment_mode, "Комментарий") : null;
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
              recipient_name=$5,entrance=$6,variant_name=$7,applicant_comment=$8,version=version+1 where id=$1 returning id,version`,
            [edit.id, premises.id, plate, recipientId, recipient?.full_name ?? null, entrance, variant?.name ?? null, comment],
          );
          await recordAudit(deps, exec, actor, "access_application.draft.edit", "access_application",
            edit.id, [building_id], { version: previous.version }, { version: previous.version + 1 });
          return saved!;
        }
        const [draft] = await exec.query<{ id: string; version: number }>(
          `insert into access_application(kind,author_person_id,premises_id,is_test,plate_number,recipient_person_id,recipient_name,entrance,variant_id,variant_name,applicant_comment)
           values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id,version`,
          [kind, actor.person.id, premises.id, actor.person.isTest, plate, recipientId, recipient?.full_name ?? null, entrance, variant?.id ?? null, variant?.name ?? null, comment],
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
      const { premises, recipient } = await validatePassParties(exec, actor, kind, card.premises_id, card.recipient_person_id);
      if (kind === "entrance_pass") {
        const [photo] = await exec.query(
          "select id from attachment where access_application_id=$1 and discarded_at is null limit 1", [id],
        );
        if (!photo) invalid("Приложите фотографию получателя");
      }
      const [clock] = await exec.query<{ at: Date | string }>("select clock_timestamp() as at");
      const now = new Date(clock!.at);
      const { building_id } = await requireGatePremises(exec, actor, premises.id, now);
      const variant = await loadVariant(exec, actor, card.variant_id, kind, true);
      if (variant) validateVariantObjects(variant, premises.id, building_id);
      const comment = variant ? variantField(card.applicant_comment, variant.comment_mode, "Комментарий") : null;
      const [assignment] = variant ? [variant] : await exec.query<{ person_id: string; reserve_person_id: string | null }>(
        "select person_id,reserve_person_id from access_application_assignment where kind=$1 and is_test=$2 for share",
        [kind, actor.person.isTest],
      );
      if (!assignment || !canHandleGateApplication(await recipientActor(exec, assignment.person_id), building_id, actor.person.isTest)) {
        invalid("Для этого вида нет действующего исполнителя");
      }
      if (variant && !canHandleGateApplication(await recipientActor(exec, variant.reserve_person_id), building_id, actor.person.isTest)) {
        invalid("Проверьте полномочия резервного дежурного");
      }
      const duration = variant?.reaction_minutes;
      const deadline = duration != null
        ? { id: null, starts: now, due: new Date(now.getTime() + duration * 60_000) }
        : kind === "entrance_pass" ? await ruleDeadline(exec, "entrance_pass_issue", now) : null;
      const number = await allocateApplicationNumber(exec, now, actor.person.isTest);
      await exec.query(
        `update access_application set state='new',number=$2,building_id=$3,recipient_name=$4,assigned_person_id=$5,
          rule_version_id=$6,submitted_at=$7,reaction_start_at=$8,reaction_due_at=$9,
          reserve_person_id=$10,reserve_escalation=$11,applicant_comment=$12,variant_name=$13,version=version+1 where id=$1`,
        [id, number, building_id, recipient?.full_name ?? null, assignment.person_id, deadline?.id ?? null,
          now.toISOString(), deadline?.starts.toISOString() ?? null, deadline?.due.toISOString() ?? null,
          assignment.reserve_person_id, duration != null, comment, variant?.name ?? null],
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

