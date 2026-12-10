import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { checkVersion } from "../requests/fsm.ts";
import { idempotent } from "../requests/service.ts";
import { enqueueNoticeBatch, recipientActor } from "../notifications/service.ts";
import { canHandleGateApplication } from "./gate-access.ts";
import { requireGatePremises } from "./gate-drafts.ts";
import { gateResponseDeadline } from "./gate-timing.ts";
import { allocateApplicationNumber } from "./app-number.ts";

interface GateShift {
  id: string;
  name: string;
  starts_at: Date | string;
  primary_person_id: string;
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
      }>(
        `select premises_id, barrier_id, version, state, expected_arrival_at from access_application
          where id = $1 and author_person_id = $2 and is_test = $3 and kind = 'gate_opening' for update`,
        [id, actor.person.id, actor.person.isTest],
      );
      if (!draft) throw new ApiError("NOT_FOUND");
      checkVersion(draft.version, expectedVersion);
      if (draft.state !== "draft") throw new ApiError("INVALID_TRANSITION", "Заявка уже отправлена");

      const [clock] = await exec.query<{ at: Date | string }>("select clock_timestamp() as at");
      const registeredAt = new Date(clock!.at);
      const premises = await requireGatePremises(exec, actor, draft.premises_id, registeredAt);
      const arrival = draft.expected_arrival_at === null ? null : new Date(draft.expected_arrival_at);
      if (arrival && arrival < registeredAt) throw new ApiError("VALIDATION_FAILED", "Время ожидаемого приезда уже прошло");
      const shifts = await exec.query<GateShift>(
        `select s.id, b.name, s.starts_at, s.primary_person_id, s.reserve_person_id
           from access_barrier_shift s join access_barrier b on b.id = s.barrier_id
          where s.barrier_id = $1 and s.is_test = $2 and b.active
            and s.starts_at <= $3 and s.ends_at > $3
          order by s.starts_at desc limit 2 for share of s, b`,
        [draft.barrier_id, actor.person.isTest, (arrival ?? registeredAt).toISOString()],
      );
      if (shifts.length !== 1) throw new ApiError("VALIDATION_FAILED", "Для шлагбаума на выбранное время не настроена одна действующая смена");
      const shift = shifts[0]!;
      for (const personId of [shift.primary_person_id, shift.reserve_person_id]) {
        const staff = await recipientActor(exec, personId);
        if (!canHandleGateApplication(staff, premises.building_id, actor.person.isTest)) {
          throw new ApiError("VALIDATION_FAILED", "Проверьте полномочия дежурного и резервного сотрудника");
        }
      }

      const [rule] = await exec.query<{ id: string; params: unknown }>(
        `select v.id, v.params from time_rule_version v join time_rule r on r.id = v.rule_id
          where r.key = 'gate_response' order by v.version desc limit 1`,
      );
      if (!rule) throw new ApiError("VALIDATION_FAILED", "Не настроен регламент реакции охраны");
      const deadline = gateResponseDeadline(registeredAt, arrival, new Date(shift.starts_at), rule.params);

      const number = await allocateApplicationNumber(exec, registeredAt, actor.person.isTest);
      const receipt: GateSubmission = {
        id, number, state: "new", version: draft.version + 1,
        submitted_at: registeredAt.toISOString(),
        reaction_start_at: deadline.startAt.toISOString(),
        reaction_due_at: deadline.dueAt.toISOString(),
      };
      await exec.query(
        `update access_application set state='new',number=$2,building_id=$3,barrier_name=$4,shift_id=$5,
            assigned_person_id=$6,reserve_person_id=$7,rule_version_id=$8,submitted_at=$9,
            reaction_start_at=$10,reaction_due_at=$11,version=$12 where id=$1`,
        [
          id, number, premises.building_id, shift.name, shift.id, shift.primary_person_id,
          shift.reserve_person_id, rule.id, receipt.submitted_at, receipt.reaction_start_at,
          receipt.reaction_due_at, receipt.version,
        ],
      );
      await recordAudit(deps, exec, actor, "access_application.submit", "access_application",
        id, [premises.building_id], { state: "draft" }, {
          state: "new", version: receipt.version, assigned_person_id: shift.primary_person_id,
        });
      const notice = { accessApplicationId: id, type: "access_application", isTest: actor.person.isTest, vars: { number } } as const;
      await enqueueNoticeBatch(exec, [
        { ...notice, personId: actor.person.id, key: `access-application:${id}:submitted`, audience: "resident",
          template: "notices.access_application.submitted" },
        { ...notice, personId: shift.primary_person_id, key: `access-application:${id}:assigned`, audience: "staff",
          bot: "worker", important: true, template: "notices.access_application.assigned" },
      ]);
      return receipt;
    });
  });
}
