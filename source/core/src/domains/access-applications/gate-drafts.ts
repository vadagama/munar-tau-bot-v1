import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { parseGateApplicationInput, type GateApplicationInput } from "./gate-input.ts";
import { checkVersion } from "../requests/fsm.ts";
import { loadVariant, validateVariantObjects, variantField } from "./application-variants.ts";
import { requireGateCard } from "./gate-queries.ts";

export interface DraftEdit { id: string; version: unknown }

export interface GateDraft extends Omit<GateApplicationInput, "premises_id"> {
  id: string;
  premises_id: string | null;
  kind: "gate_opening";
  state: "draft";
  version: number;
  created_at: string;
}

type GateDraftRow = Omit<GateDraft, "expected_arrival_at" | "created_at"> & {
  expected_arrival_at: string | Date | null;
  created_at: string | Date;
};

const isoDate = (value: string | Date): string => new Date(value).toISOString();

export async function getGateDraft(exec: DbExecutor, actor: Actor, id: string): Promise<GateDraft> {
  if (actor.person.status !== "active") throw new ApiError("NOT_FOUND");
  const [row] = await exec.query<GateDraftRow>(
    `select id, kind, state, premises_id, barrier_id, plate_number, arrival_mode,
            expected_arrival_at, track_url, version, created_at, variant_id, variant_name, applicant_comment
       from access_application
      where id = $1 and author_person_id = $2 and is_test = $3
        and kind = 'gate_opening' and state = 'draft'`,
    [id, actor.person.id, actor.person.isTest],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    ...row,
    expected_arrival_at: row.expected_arrival_at === null ? null : isoDate(row.expected_arrival_at),
    created_at: isoDate(row.created_at),
  };
}

export async function createGateDraft(
  deps: RegistryDeps,
  actor: Actor,
  input: Row,
  key: unknown,
  edit?: DraftEdit,
): Promise<GateDraft> {
  if (actor.person.status !== "active") throw new ApiError("FORBIDDEN");
  const form = parseGateApplicationInput(input);
  const commentInput = input.variant_id ? input.applicant_comment : variantField(input.applicant_comment, "optional", "Комментарий");
  const variantFields = input.variant_id ? { variant_id: input.variant_id, applicant_comment: commentInput }
    : commentInput ? { applicant_comment: commentInput } : {};
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    const { id } = await idempotent(exec, actor, "access-application.gate.draft", key, { ...form, ...variantFields, ...(edit ? { edit } : {}) }, async () => {
      const premises = form.premises_id ? await requireGatePremises(exec, actor, form.premises_id) : null;

      const variant = await loadVariant(exec, actor, input.variant_id, "gate_opening", true);
      if (variant) {
        if (!premises || !form.premises_id) throw new ApiError("VALIDATION_FAILED", "Выберите помещение");
        validateVariantObjects(variant, form.premises_id, premises.building_id, form.barrier_id);
      }
      const comment = variantField(commentInput, variant?.comment_mode ?? "optional", "Комментарий");
      const track = variant ? variantField(form.track_url, variant.track_mode, "Ссылка на трек") : form.track_url;

      if (edit) {
        const previous = await requireGateCard(exec, actor, edit.id, { write: true, lock: true });
        if (previous.kind !== "gate_opening" || previous.state !== "draft") throw new ApiError("INVALID_TRANSITION");
        checkVersion(previous.version, edit.version);
        if ((previous.variant_id ?? null) !== (variant?.id ?? null)) throw new ApiError("INVALID_TRANSITION");
        const [changed] = await exec.query<{ id: string }>(
          `update access_application a set premises_id=$2,barrier_id=b.id,plate_number=$3,arrival_mode=$4,
             expected_arrival_at=$5,track_url=$6,applicant_comment=$8,variant_name=$9,version=a.version+1
            from access_barrier b where a.id=$1 and b.id=$7 and b.active and (b.kind='barrier' or b.id=any($10::uuid[])) returning a.id`,
          [edit.id, form.premises_id, form.plate_number, form.arrival_mode,
            form.expected_arrival_at, track, form.barrier_id, comment, variant?.name ?? null, variant?.barrier_ids ?? []],
        );
        if (!changed) throw new ApiError("VALIDATION_FAILED", "Шлагбаум недоступен");
        await recordAudit(deps, exec, actor, "access_application.draft.edit", "access_application",
          edit.id, premises ? [premises.building_id] : [], { version: previous.version }, { version: previous.version + 1 });
        return changed;
      }
      const [draft] = await exec.query<{ id: string }>(
        `insert into access_application
           (kind, author_person_id, premises_id, barrier_id, is_test, plate_number,
            arrival_mode, expected_arrival_at, track_url, variant_id, variant_name, applicant_comment)
         select 'gate_opening', $1, $2, b.id, $3, $4, $5, $6, $7,$9,$10,$11
           from access_barrier b where b.id = $8 and b.active and (b.kind='barrier' or b.id=any($12::uuid[]))
         returning id`,
        [
          actor.person.id, form.premises_id, actor.person.isTest, form.plate_number,
          form.arrival_mode, form.expected_arrival_at, track, form.barrier_id,
          variant?.id ?? null, variant?.name ?? null, comment, variant?.barrier_ids ?? [],
        ],
      );
      if (!draft) throw new ApiError("VALIDATION_FAILED", "Шлагбаум недоступен");
      await recordAudit(deps, exec, actor, "access_application.draft.create", "access_application",
        draft.id, premises ? [premises.building_id] : [], null, { kind: "gate_opening", state: "draft" });
      return draft;
    });
    return getGateDraft(exec, actor, id);
  });
}

export async function requireGatePremises(exec: DbExecutor, actor: Actor, premisesId: string | null, at: Date | null = null) {
  const [premises] = await exec.query<{ building_id: string }>(
    `with almaty as (select (coalesce($4::timestamptz,clock_timestamp()) at time zone 'Asia/Almaty')::date as today)
     select p.building_id
       from premises p join connection c on c.premises_id = p.id
       join person n on n.id = c.person_id
       cross join almaty
      where p.id = $1 and p.status = 'active' and p.is_test = $3
        and c.person_id = $2 and c.status = 'active'
        and n.status = 'active' and n.is_test = $3
        and (c.start_date is null or c.start_date <= almaty.today)
        and (c.end_date is null or c.end_date >= almaty.today)`,
    [premisesId, actor.person.id, actor.person.isTest, at?.toISOString() ?? null],
  );
  if (!premises) throw new ApiError("FORBIDDEN", "Нужна действующая связь с помещением");
  return premises;
}
