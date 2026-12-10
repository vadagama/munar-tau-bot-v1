import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import { lockAudience } from "../registry/audience-lock.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import type { Row } from "../registry/validation.ts";
import { idempotent } from "../requests/service.ts";
import { parseGateApplicationInput, type GateApplicationInput } from "./gate-input.ts";
import { checkVersion } from "../requests/fsm.ts";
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
            expected_arrival_at, track_url, version, created_at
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
  return deps.db.transaction(async exec => {
    await lockAudience(exec);
    const { id } = await idempotent(exec, actor, "access-application.gate.draft", key, edit ? { ...form, edit } : form, async () => {
      const premises = await requireGatePremises(exec, actor, form.premises_id);

      if (edit) {
        const previous = await requireGateCard(exec, actor, edit.id, { write: true, lock: true });
        if (previous.kind !== "gate_opening" || previous.state !== "draft") throw new ApiError("INVALID_TRANSITION");
        checkVersion(previous.version, edit.version);
        const [changed] = await exec.query<{ id: string }>(
          `update access_application a set premises_id=$2,barrier_id=b.id,plate_number=$3,arrival_mode=$4,
             expected_arrival_at=$5,track_url=$6,version=a.version+1
            from access_barrier b where a.id=$1 and b.id=$7 and b.active returning a.id`,
          [edit.id, form.premises_id, form.plate_number, form.arrival_mode,
            form.expected_arrival_at, form.track_url, form.barrier_id],
        );
        if (!changed) throw new ApiError("VALIDATION_FAILED", "Шлагбаум недоступен");
        await recordAudit(deps, exec, actor, "access_application.draft.edit", "access_application",
          edit.id, [premises.building_id], { version: previous.version }, { version: previous.version + 1 });
        return changed;
      }
      const [draft] = await exec.query<{ id: string }>(
        `insert into access_application
           (kind, author_person_id, premises_id, barrier_id, is_test, plate_number,
            arrival_mode, expected_arrival_at, track_url)
         select 'gate_opening', $1, $2, b.id, $3, $4, $5, $6, $7
           from access_barrier b where b.id = $8 and b.active
         returning id`,
        [
          actor.person.id, form.premises_id, actor.person.isTest, form.plate_number,
          form.arrival_mode, form.expected_arrival_at, form.track_url, form.barrier_id,
        ],
      );
      if (!draft) throw new ApiError("VALIDATION_FAILED", "Шлагбаум недоступен");
      await recordAudit(deps, exec, actor, "access_application.draft.create", "access_application",
        draft.id, [premises.building_id], null, { kind: "gate_opening", state: "draft" });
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
