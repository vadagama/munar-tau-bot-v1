import { ApiError } from "../../errors/api.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor, ResourceRef } from "../../pdp/types.ts";
import { buildAuditInput } from "../audit/entry.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { content } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { buildActorForProfile } from "./actor-service.ts";
import { notifyRoleChange } from "./staff-notice.ts";
import {
  currentRoles,
  listStaffAssignments,
  type StaffDeps,
  staffRoleVersion,
} from "./staff.ts";

export const DEMO_TECH_ADMIN_GRANTED = "tech.staff.demo_tech_admin.granted";
const EXPIRED = "tech.staff.demo_tech_admin.expired";
const ROLE = "tech_admin";
const ALMATY_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Almaty",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

export function demoTechAdminResource(
  targetId: string,
  ownerId: string | undefined,
): ResourceRef {
  return ownerId ? { demoTechAdminGrant: { ownerId, targetId } } : {};
}

export function demoTechAdminDeadline(value: unknown, now: Date): string {
  const timestamp = typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/
        .test(value)
    ? Date.parse(value)
    : NaN;
  if (
    !Number.isFinite(timestamp) || timestamp <= now.getTime() ||
    ALMATY_DAY.format(new Date(timestamp - 1)) !== ALMATY_DAY.format(now)
  ) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "Укажите будущий срок не позднее полуночи по Алматы",
    );
  }
  return new Date(timestamp).toISOString();
}

export async function grantDemoTechAdmin(
  deps: StaffDeps,
  actor: Actor,
  targetId: string,
  ownerId: string | undefined,
  input: Record<string, unknown>,
  key: unknown,
  clock = () => new Date(),
) {
  const resource = demoTechAdminResource(targetId, ownerId);
  if (!can(actor, "staff.demo_tech_admin.grant", resource).allow) {
    throw new ApiError("FORBIDDEN");
  }
  const reason = content(input.reason, "причину временного доступа");
  if (typeof input.expected_version !== "string") {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия перечня ролей");
  }

  return deps.db.transaction(async (exec) => {
    for (const id of [actor.person.id, targetId].sort()) {
      await deps.admin.lockPerson(exec, id);
    }
    const profile = await deps.admin.getProfile(exec, actor.profile.id);
    if (!profile || profile.archivedAt) throw new ApiError("FORBIDDEN");
    const fresh = await buildActorForProfile(
      deps.admin,
      exec,
      profile,
      clock(),
    );
    if (!can(fresh, "staff.demo_tech_admin.grant", resource).allow) {
      throw new ApiError("FORBIDDEN");
    }
    const target = await deps.admin.getPerson(exec, targetId);
    if (
      !target || target.status !== "active" ||
      target.isTest !== fresh.person.isTest ||
      !await deps.admin.hasActiveProfile(exec, targetId)
    ) {
      throw new ApiError("NOT_FOUND");
    }
    return idempotent(
      exec,
      fresh,
      `staff:${targetId}:demo-tech-admin`,
      key,
      input,
      async () => {
        const now = clock();
        const expiresAt = demoTechAdminDeadline(input.valid_until, now);
        const rows = await listStaffAssignments(deps, exec, targetId);
        if (input.expected_version !== await staffRoleVersion(rows)) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        if (
          rows.some((row) =>
            row.role === ROLE && row.status === "active" &&
            (row.validUntil === null ||
              Date.parse(row.validUntil) > now.getTime())
          )
        ) {
          throw new ApiError(
            "CONCURRENT_MODIFICATION",
            "У пользователя уже есть назначение техадминистратора",
          );
        }
        const before = currentRoles(rows, now);
        const assignmentId = await deps.admin.insertAssignment(exec, {
          personId: targetId,
          role: ROLE,
          financialRights: false,
          registryExportRights: false,
          regulationsRights: false,
          validFrom: null,
          validUntil: expiresAt,
          scopeBuildingIds: [],
          assignedByPersonId: fresh.person.id,
        });
        const after = currentRoles(
          await listStaffAssignments(deps, exec, targetId),
          now,
        );
        await deps.admin.revokeSessionsForPerson(exec, targetId, reason, now);
        await deps.audit.append(
          exec,
          buildAuditInput(fresh, {
            action: DEMO_TECH_ADMIN_GRANTED,
            entityType: "staff_assignment",
            entityId: assignmentId,
            before: { roles: before },
            after: { roles: after, valid_until: expiresAt },
            reason,
            buildingIds: [],
            meta: { person_id: targetId },
          }),
        );
        await notifyRoleChange(
          exec,
          fresh,
          targetId,
          before,
          after,
          reason,
          `staff:demo-tech-admin:${assignmentId}`,
          target.isTest,
        );
        return {
          id: assignmentId,
          role: ROLE,
          valid_until: expiresAt,
          roles: after,
        };
      },
    );
  });
}

/** valid_until действует независимо от расписания. Задание завершает назначение в журнале. */
export async function expireDemoTechAdmins(
  deps: RegistryDeps,
): Promise<number> {
  return deps.db.transaction(async (exec) => {
    const expired = await exec.query<
      { id: string; person_id: string; valid_until: string }
    >(
      `with due as (
         select assignment.id from staff_assignment assignment
         where assignment.role='tech_admin' and assignment.status='active'
           and assignment.valid_until <= now()
           and exists (
             select 1 from audit_log audit where audit.entity_type='staff_assignment'
               and audit.entity_id=assignment.id and audit.action=$1
           )
         order by assignment.valid_until, assignment.id
         limit 50 for update of assignment skip locked
       )
       update staff_assignment assignment set status='revoked', revoked_by=null
       from due where assignment.id=due.id
       returning assignment.id, assignment.person_id, assignment.valid_until`,
      [DEMO_TECH_ADMIN_GRANTED],
    );
    for (const assignment of expired) {
      await deps.audit.append(exec, {
        actorPersonId: null,
        actorProfileId: null,
        emulationSessionId: null,
        emulatedPersonId: null,
        action: EXPIRED,
        entityType: "staff_assignment",
        entityId: assignment.id,
        before: {
          role: ROLE,
          status: "active",
          valid_until: assignment.valid_until,
        },
        after: { role: ROLE, status: "revoked" },
        reason: "Истёк срок временного доступа",
        scopeBuildings: [],
        meta: { person_id: assignment.person_id },
      });
    }
    return expired.length;
  });
}
