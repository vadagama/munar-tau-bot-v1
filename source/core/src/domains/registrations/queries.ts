import { jsonValue, type Row } from "../registry/validation.ts";
import type { Actor } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import { registryScope } from "../registry/access.ts";
import type { RegistryDeps } from "../registry/service.ts";

// Анкеты на рассмотрении — очередь, из списка не прячем (REG-01).
const ACTIVE_REVIEW_STATES = new Set(["pending_review", "need_clarification", "disputed"]);

function registrationTime(value: unknown): number {
  // postgres.js возвращает timestamptz объектом Date, API-фикстуры — строкой ISO.
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isLaterRegistration(a: Row, b: Row): boolean {
  const ta = registrationTime(a.created_at), tb = registrationTime(b.created_at);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta > tb;
  return String(a.id) > String(b.id);
}

/** Одна строка списка на человека (REG-02a, ADR-016): исторические анкеты
 *  остаются в БД, но в кабинете не дублируются. Завершённые анкеты
 *  (подтверждена/отказ/отозвана) схлопываются по человеку — person_id, иначе
 *  Telegram-аккаунт, иначе строка сама по себе; привязки помещений (/add) не
 *  создают отдельных подтверждённых регистраций — их история видна в журнале
 *  анкеты (решение владельца 24.10.2026). В группе побеждает основная анкета
 *  (без помещения), затем действующая, затем свежайшая — как в справочнике
 *  жителей. Анкеты на рассмотрении видны всегда; совпадение телефона людей
 *  не объединяет. */
export function dedupeRegistrations(rows: Row[]): Row[] {
  const current = new Map<string, Row>();
  const queue: Row[] = [];
  for (const row of rows) {
    if (ACTIVE_REVIEW_STATES.has(String(row.state))) {
      queue.push(row);
      continue;
    }
    const identity = String(row.person_id ?? row.telegram_user_id ?? row.id);
    const prev = current.get(identity);
    if (!prev || preferredRegistration(row, prev)) current.set(identity, row);
  }
  return [...queue, ...current.values()].sort((a, b) =>
    isLaterRegistration(a, b) ? -1 : 1,
  );
}

/** Приоритет в группе завершённых анкет — как в справочнике жителей
 *  (listRegistry): основная анкета (без помещения) → действующая (не отозвана)
 *  → свежайшая. */
function preferredRegistration(row: Row, prev: Row): boolean {
  const main = row.premises_id == null;
  const prevMain = prev.premises_id == null;
  if (main !== prevMain) return main;
  const withdrawn = String(row.state) === "withdrawn";
  const prevWithdrawn = String(prev.state) === "withdrawn";
  if (withdrawn !== prevWithdrawn) return !withdrawn;
  return isLaterRegistration(row, prev);
}

export function registrationReviewScope(actor: Actor) {
  if (!can(actor, "registration.review").allow) throw new ApiError("FORBIDDEN");
  return actor.assignments.some(a => a.role === "tech_admin") ? null : registryScope(actor);
}

/** REG-01/02а, ADR-028. Активные анкеты не схлопываются по человеку.
 * Считаем обе очереди до ограничения выдачи, в одном снимке данных.
 * Точность времени совпадает с Date в dedupeRegistrations. */
export async function registrationReviewQueues(deps: RegistryDeps, actor: Actor) {
  const scope = registrationReviewScope(actor);
  const rows = await deps.db.query<Row>(`with ranked as (
      select r.id,r.state,r.premises_id,p.building_id,p.kind,p.number,
        r.draft->>'full_name' as full_name,
        count(*) over (partition by (r.premises_id is not null)) as queue_total,
        row_number() over (partition by (r.premises_id is not null)
          order by date_trunc('milliseconds',r.created_at) desc,r.id desc) as position_in_queue
      from registration r left join premises p on p.id=r.premises_id
      where ($1::uuid[] is null or r.premises_id is null or p.building_id=any($1::uuid[]))
        and r.is_test=$2 and r.superseded_by is null and r.state=any($3::text[])
    )
    select q.*,b.code as building_code,b.name as building_name
    from ranked q left join building_with_address b on b.id=q.building_id
    where q.position_in_queue<=20 order by q.position_in_queue`,
    [scope, actor.person.isTest, [...ACTIVE_REVIEW_STATES]]);
  function queue(binding: boolean) {
    const items = rows.filter(row => (row.premises_id != null) === binding);
    return { total: Number(items[0]?.queue_total ?? 0), items };
  }
  return { primary: queue(false), bindings: queue(true) };
}

export async function listRegistrations(
  deps: RegistryDeps,
  actor: Actor,
): Promise<Row[]> {
  const scope = registrationReviewScope(actor);
  const rows = await deps.db.query<Row>(
    `select r.*,p.building_id,p.kind,p.number,b.code as building_code,b.name as building_name,
    (select pr.telegram_username from profile pr where pr.person_id=r.person_id and pr.archived_at is null order by pr.id desc limit 1) as profile_telegram_username
    from registration r left join premises p on p.id=r.premises_id left join building_with_address b on b.id=p.building_id
    where ($1::uuid[] is null or r.premises_id is null or p.building_id=any($1::uuid[])) and r.is_test=$2 and r.superseded_by is null order by r.created_at desc`,
    [scope, actor.person.isTest],
  );
  return dedupeRegistrations(rows).map(({ profile_telegram_username, ...row }) => ({ ...row,
    telegram_username: profile_telegram_username ?? row.telegram_username,
    draft: jsonValue<Row>(row.draft),
    confirmed_draft: row.confirmed_draft ? jsonValue<Row>(row.confirmed_draft) : null,
    can_manage: row.state !== "withdrawn" && can(actor, "registration.manage").allow,
  }));
}
