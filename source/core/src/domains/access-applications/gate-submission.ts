import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { checkVersion } from "../requests/fsm.ts";
import { idempotent } from "../../db/idempotency.ts";
import { enqueueNoticeBatch } from "../notifications/outbox.ts";
import { recipientActor } from "../notifications/recipient.ts";
import { canHandleGateApplication } from "./gate-access.ts";
import { requireGatePremises } from "./gate-drafts.ts";
import { getApplicationKindSettings } from "./fixed-kind-settings.ts";
import { gateResponseDeadline } from "./gate-timing.ts";
import { loadVariant, validateVariantObjects, variantField } from "./application-variants.ts";
import { allocateApplicationNumber } from "./app-number.ts";

interface GateAssignment {
  name: string;
  person_id: string;
  reserve_person_id: string;
}

export interface GateSubmission {
  id: string;
  number: string;
  state: "new";
  version: number;
  submitted_at: string;
  reaction_start_at: string;
  reaction_due_at: string;
}

export async function submitGateDraft(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  expectedVersion: unknown,
  key: unknown,
): Promise<GateSubmission> {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    return idempotent(exec, actor, "access-application.gate.submit", key, { id, expectedVersion }, async () => {
      const [draft] = await exec.query<{
        premises_id: string | null; barrier_id: string; version: number;
        state: string; expected_arrival_at: Date | string | null;
        variant_id: string | null; applicant_comment: string | null; track_url: string | null;
      }>(
        `select premises_id, barrier_id, version, state, expected_arrival_at, variant_id, applicant_comment, track_url from access_application
          where id = $1 and author_person_id = $2 and is_test = $3 and kind = 'gate_opening' for update`,
        [id, actor.person.id, actor.person.isTest],
      );
      if (!draft) throw new ApiError("NOT_FOUND");
      checkVersion(draft.version, expectedVersion);
      if (draft.state !== "draft") throw new ApiError("INVALID_TRANSITION", "Заявка уже отправлена");

      const [clock] = await exec.query<{ at: Date | string }>("select clock_timestamp() as at");
      const registeredAt = new Date(clock!.at);
      const premises = draft.premises_id ? await requireGatePremises(exec, actor, draft.premises_id, registeredAt) : null;
      const buildingId = premises?.building_id ?? null;
      const arrival = draft.expected_arrival_at === null ? null : new Date(draft.expected_arrival_at);
      if (arrival && arrival < registeredAt) throw new ApiError("VALIDATION_FAILED", "Время ожидаемого приезда уже прошло");
      const variant = await loadVariant(exec, actor, draft.variant_id, "gate_opening", true);
      if (variant) {
        if (!draft.premises_id || !buildingId) throw new ApiError("VALIDATION_FAILED", "Выберите помещение");
        validateVariantObjects(variant, draft.premises_id, buildingId, draft.barrier_id);
      }
      const settings = variant ? undefined : await getApplicationKindSettings(exec, "gate_opening");
      const comment = variantField(draft.applicant_comment, variant?.comment_mode ?? "optional", "Комментарий");
      const track = variant ? variantField(draft.track_url, variant.track_mode, "Ссылка на трек") : draft.track_url ?? null;
      let assignment: GateAssignment | undefined;
      if (variant) {
        const [barrier] = await exec.query<{ name: string }>(
          "select name from access_barrier where id=$1 and active and (kind='barrier' or id=any($2::uuid[])) for share",
          [draft.barrier_id, variant.barrier_ids],
        );
        if (barrier) assignment = { name: barrier.name, person_id: variant.person_id, reserve_person_id: variant.reserve_person_id };
      } else {
        [assignment] = await exec.query<GateAssignment>(
        `select b.name, a.person_id, a.reserve_person_id
           from access_barrier b join access_application_assignment a on a.kind='gate_opening' and a.is_test=$2
          where b.id=$1 and b.active and b.kind='barrier' for share of b,a`,
        [draft.barrier_id, actor.person.isTest],
        );
      }
      if (!assignment) throw new ApiError("VALIDATION_FAILED", "Шлагбаум отключён или дежурные для заявки не настроены");
      for (const personId of [assignment.person_id, assignment.reserve_person_id]) {
        const staff = await recipientActor(exec, personId);
        if (!canHandleGateApplication(staff, buildingId, actor.person.isTest, true)) {
          throw new ApiError("VALIDATION_FAILED", "Проверьте полномочия дежурного и резервного сотрудника");
        }
      }

      const duration = variant?.reaction_minutes ? variant.reaction_minutes * 60 : settings?.reaction_seconds;
      const [rule] = duration != null
        ? [{ id: null, params: { hours: duration / 3600, clock: "calendar", advance_minutes: variant?.advance_minutes ?? 0 } }]
        : await exec.query<{ id: string; params: unknown }>(
        `select v.id, v.params from time_rule_version v join time_rule r on r.id = v.rule_id
          where r.key = 'gate_response' order by v.version desc limit 1`,
      );
      if (!rule) throw new ApiError("VALIDATION_FAILED", "Не настроен регламент реакции охраны");
      const deadline = gateResponseDeadline(registeredAt, arrival, rule.params);

      const number = await allocateApplicationNumber(exec, registeredAt, actor.person.isTest);
      const receipt: GateSubmission = {
        id, number, state: "new", version: draft.version + 1,
        submitted_at: registeredAt.toISOString(),
        reaction_start_at: deadline.startAt.toISOString(),
        reaction_due_at: deadline.dueAt.toISOString(),
      };
      await exec.query(
        `update access_application set state='new',number=$2,building_id=$3,barrier_name=$4,
            assigned_person_id=$5,reserve_person_id=$6,rule_version_id=$7,submitted_at=$8,
            reaction_start_at=$9,reaction_due_at=$10,version=$11,
            reserve_escalation=$12,applicant_comment=$13,track_url=$14,variant_name=$15,kind_name=$16 where id=$1`,
        [
          id, number, buildingId, assignment.name, assignment.person_id,
          assignment.reserve_person_id, rule.id, receipt.submitted_at, receipt.reaction_start_at,
          receipt.reaction_due_at, receipt.version, duration != null, comment, track, variant?.name ?? null, settings?.name ?? null,
        ],
      );
      await recordAudit(deps, exec, actor, "access_application.submit", "access_application",
        id, buildingId ? [buildingId] : [], { state: "draft" }, {
          state: "new", version: receipt.version, assigned_person_id: assignment.person_id,
        });
      const notice = { accessApplicationId: id, type: "access_application", isTest: actor.person.isTest, vars: { number } } as const;
      await enqueueNoticeBatch(exec, [
        { ...notice, personId: actor.person.id, key: `access-application:${id}:submitted`, audience: "resident",
          template: "notices.access_application.submitted" },
        { ...notice, personId: assignment.person_id, key: `access-application:${id}:assigned`, audience: "staff",
          bot: "worker", important: true, template: "notices.access_application.assigned" },
      ]);
      return receipt;
    });
  });
}
