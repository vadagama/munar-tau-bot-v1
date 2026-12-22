import type { Actor, StaffRole } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import {
  canManageRole,
  canManageStaff,
  effectiveRoles,
} from "../../pdp/roles.ts";
import { STAFF_ROLES } from "../../pdp/types.ts";
import { isAssignmentEffective } from "../../pdp/actor.ts";
import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { recordAudit } from "../registry/service.ts";
import type { AdminRepo, AssignmentListRecord } from "./port.ts";
import { content } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { buildActorForProfile } from "./actor-service.ts";
import { notifyRoleChange } from "./staff-notice.ts";
import { authorizeRoleChange, canAppointChairman, staffRolesInput } from "./staff-policy.ts";
export interface StaffDeps extends RegistryDeps {
  admin: AdminRepo;
}
function requireStaff(actor: Actor, edit = false) {
  if (actor.person.status !== "active" || !can(actor, edit ? "staff.edit" : "staff.read").allow) {
    throw new ApiError("FORBIDDEN");
  }
}
export function currentRoles(rows: AssignmentListRecord[], now: Date): StaffRole[] {
  return [
    ...new Set(
      rows.filter((row) => isAssignmentEffective(row, now)).map((row) =>
        row.role
      ),
    ),
  ].sort();
}
export async function staffRoleVersion(rows: AssignmentListRecord[]): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify(
        rows.map(
          (r) => [
            r.id,
            r.role,
            r.status,
            r.validFrom,
            r.validUntil,
            r.financialRights,
            r.registryExportRights,
            r.regulationsRights,
            r.scopeBuildingIds,
          ],
        ).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ),
    ),
  );
  return Array.from(
    new Uint8Array(bytes),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function listStaffAssignments(deps: StaffDeps, exec: DbExecutor, id: string) {
  const rows = await deps.admin.listAssignments(exec, {
    personId: id,
    activeOnly: false,
    limit: 5001,
  });
  if (rows.length > 5000) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "История назначений слишком велика для этой операции",
    );
  }
  return rows;
}
export async function staffDetail(deps: StaffDeps, actor: Actor, id: string) {
  requireStaff(actor);
  const person = await deps.admin.getPerson(deps.db, id);
  if (!person || person.isTest !== actor.person.isTest) {
    throw new ApiError("NOT_FOUND");
  }
  const rows = await listStaffAssignments(deps, deps.db, id),
    roles = currentRoles(rows, new Date());
  const [{ tasks = 0, requests = 0, schedules = 0 } = {}] = await deps.db.query<
    { tasks: number; requests: number; schedules: number }
  >(
    `select (select count(*)::int from task where assignee_person_id=$1 and state not in ('accepted_admin','canceled')) tasks,
      (select count(*)::int from request where assigned_admin_person_id=$1 and state not in ('closed','canceled','rejected','draft')) requests,
      (select count(*)::int from job_schedule where configured_by=$1 and enabled) schedules`,
    [id],
  );
  const history = await deps.db.query(
    `select a.id,a.at,a.action,a.reason,a.before,a.after,p.full_name as actor_name
    from audit_log a left join person p on p.id=a.actor_person_id
    where a.entity_type='person' and a.entity_id=$1 and a.action='staff.roles.changed' order by a.id desc limit 100`,
    [id],
  );
  const [contact] = await deps.db.query<{ telegram_username: string | null }>(
    `select pr.telegram_username from profile pr where pr.person_id=$1 and pr.archived_at is null order by pr.id desc limit 1`,
    [id],
  );
  const activeRoles = rows.filter((r) => r.status === "active").map((r) => r.role);
  const manage = canManageStaff(actor, id, activeRoles);
  const appoint = canAppointChairman(actor) && actor.person.id !== id &&
    !activeRoles.some((role) => role === "tech_admin" || role === "root_admin") &&
    !rows.some((row) => row.role === "chairman" &&
      row.status === "active" && (!row.validUntil || Date.parse(row.validUntil) > Date.now()));
  return {
    id: person.id,
    full_name: person.fullName,
    telegram_username: contact?.telegram_username ?? null,
    phone_e164: person.phoneE164,
    roles,
    effective_roles: effectiveRoles(roles),
    can_remove: manage && activeRoles.length > 0,
    available_roles: staffAvailableRoles(actor).filter((role) => role === "chairman" ? appoint : manage),
    version: await staffRoleVersion(rows),
    can_edit: await deps.admin.hasActiveProfile(deps.db, id) &&
      person.status === "active" && (manage || appoint),
    workload: { tasks, requests, schedules },
    history,
    assignments: rows.map((r) => ({
      id: r.id,
      role: r.role,
      status: r.status,
      created_at: r.createdAt,
      assigned_by: r.assignedBy,
      revoked_by: r.revokedBy,
    })),
  };
}
export function staffAvailableRoles(actor: Actor): StaffRole[] {
  const own = actor.assignedRoles ?? actor.assignments.map((a) => a.role);
  return STAFF_ROLES.filter((role) =>
    role === "chairman" ? canAppointChairman(actor) : canManageRole(own, role)
  );
}
async function chairmanOccupied(exec: DbExecutor, isTest: boolean): Promise<boolean> {
  const rows = await exec.query(
    `select 1 from staff_assignment a join person p on p.id=a.person_id
     where a.role='chairman' and a.status='active' and p.is_test=$1
       and (a.valid_until is null or a.valid_until>now()) limit 1`,
    [isTest],
  );
  return rows.length > 0;
}

export async function staffList(deps: StaffDeps, actor: Actor) {
  requireStaff(actor);
  const items = await deps.db.query(
    `select p.id,p.full_name,p.phone_e164,
    (select pr.telegram_username from profile pr where pr.person_id=p.id and pr.archived_at is null order by pr.id desc limit 1) telegram_username,
    coalesce(array_agg(distinct a.role::text) filter(where a.status='active' and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now())),array[]::text[]) roles,
    coalesce(bool_or(a.status='active' and a.valid_from>now() and (a.valid_until is null or a.valid_until>now())),false) scheduled,
    (select count(*)::int from task t where t.assignee_person_id=p.id and t.state not in ('accepted_admin','canceled')) open_tasks
    from person p join staff_assignment a on a.person_id=p.id where p.is_test=$1 and p.status='active'
    group by p.id order by p.full_name,p.id limit 1000`,
    [actor.person.isTest],
  );
  return {
    items,
    available_roles: staffAvailableRoles(actor),
    chairman_occupied: canAppointChairman(actor) && await chairmanOccupied(deps.db, actor.person.isTest),
    can_edit: can(actor, "staff.edit").allow,
  };
}
export async function staffCandidates(
  deps: StaffDeps,
  actor: Actor,
  query: string,
) {
  requireStaff(actor, true);
  return deps.db.query(
    `select p.id,p.full_name,p.phone_e164 from person p
    where p.status='active' and p.is_test=$1 and (p.full_name ilike $2 or p.phone_e164 ilike $2)
    and p.id<>$3 and exists(select 1 from profile f where f.person_id=p.id and f.archived_at is null)
    and not exists(select 1 from staff_assignment a where a.person_id=p.id and a.status='active'
      and (a.valid_until is null or a.valid_until>now()))
    order by p.full_name,p.id limit 50`,
    [actor.person.isTest, `%${query.slice(0, 120)}%`, actor.person.id],
  );
}
export async function saveStaffRoles(
  deps: StaffDeps,
  actor: Actor,
  id: string,
  input: Record<string, unknown>,
  key: unknown,
) {
  requireStaff(actor, true);
  const next = staffRolesInput(input.roles),
    reason = content(input.reason, "причину изменения ролей");
  if (typeof input.expected_version !== "string") {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия перечня ролей");
  }
  return deps.db.transaction(async (exec) => {
    for (const personId of [...new Set([id, actor.person.id])].sort()) {
      await deps.admin.lockPerson(exec, personId);
    }
    const profile = await deps.admin.getProfile(exec, actor.profile.id);
    if (!profile || profile.archivedAt) throw new ApiError("FORBIDDEN");
    const fresh = await buildActorForProfile(
      deps.admin,
      exec,
      profile,
      new Date(),
    );
    requireStaff(fresh, true);
    const person = await deps.admin.getPerson(exec, id);
    if (
      !person || person.status !== "active" ||
      person.isTest !== fresh.person.isTest ||
      !await deps.admin.hasActiveProfile(exec, id)
    ) {
      throw new ApiError(
        "VALIDATION_FAILED",
        "Выберите зарегистрированного пользователя с действующим профилем",
      );
    }
    const rows = await listStaffAssignments(deps, exec, id),
      before = currentRoles(rows, new Date());
    const active = rows.filter((row) => row.status === "active");
    const appointing = next.includes("chairman");
    if (appointing) {
      if (!canAppointChairman(fresh) || id === fresh.person.id ||
          active.some((r) => r.role === "tech_admin" || r.role === "root_admin")) {
        throw new ApiError("FORBIDDEN");
      }
    } else {
      authorizeRoleChange(fresh, id, active.map((r) => r.role), next);
    }
    return idempotent(
      exec,
      fresh,
      `staff:${id}:roles`,
      key,
      input,
      async () => {
        if (input.expected_version !== await staffRoleVersion(rows)) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const added = next.filter((r) => !before.includes(r)),
          removed = before.filter((r) => !next.includes(r));
        if (
          !added.length && !removed.length &&
          !rows.some((r) =>
            r.status === "active" && !isAssignmentEffective(r, new Date())
          )
        ) {
          throw new ApiError(
            "VALIDATION_FAILED",
            "Перечень ролей не изменился",
          );
        }
        if (appointing) {
          if (added.length !== 1 || added[0] !== "chairman" || removed.length) {
            throw new ApiError("FORBIDDEN", "При назначении председателя другие роли должны сохраниться");
          }
          // У разных кандидатов разные блокировки person. Место председателя одно в каждой среде данных.
          await exec.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
            `staff:chairman:${person.isTest}`,
          ]);
          if (await chairmanOccupied(exec, person.isTest)) {
            throw new ApiError("VALIDATION_FAILED", "В ОСИ уже есть назначение председателя. Для смены требуется передача полномочий.");
          }
        }
        const retained = new Set<StaffRole>(appointing ? before : []);
        // При назначении председателя сохраняются также сроки и будущие назначения.
        for (const row of appointing ? [] : active) {
          if (
            next.includes(row.role) && isAssignmentEffective(row, new Date()) &&
            !retained.has(row.role)
          ) retained.add(row.role);
          else await deps.admin.revokeAssignment(exec, row.id, fresh.person.id);
        }
        for (const role of next.filter((r) => !retained.has(r))) {
          await deps.admin.insertAssignment(exec, {
            personId: id,
            role,
            financialRights: false,
            registryExportRights: false,
            regulationsRights: false,
            validFrom: null,
            validUntil: null,
            scopeBuildingIds: [],
            assignedByPersonId: fresh.person.id,
          });
        }
        if (removed.length) {
          await deps.admin.revokeSessionsForPerson(
            exec,
            id,
            reason,
            new Date(),
          );
        }
        await recordAudit(
          deps,
          exec,
          fresh,
          "staff.roles.changed",
          "person",
          id,
          [],
          { roles: before },
          { roles: next },
          reason,
        );
        await notifyRoleChange(
          exec,
          fresh,
          id,
          before,
          next,
          reason,
          `staff:${id}:${await staffRoleVersion(rows)}:${String(key)}`,
          person.isTest,
        );
        return {
          id,
          roles: next,
          version: await staffRoleVersion(await listStaffAssignments(deps, exec, id)),
        };
      },
    );
  });
}
