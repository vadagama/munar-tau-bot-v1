import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor, ResourceRef, StaffRole } from "../../pdp/types.ts";
import { content, idempotent } from "../requests/service.ts";
import { recordAudit } from "../registry/service.ts";
import { buildActorForProfile } from "./actor-service.ts";
import { notifyRoleChange } from "./staff-notice.ts";
import {
  currentRoles,
  listStaffAssignments,
  type StaffDeps,
  staffRoleVersion,
} from "./staff.ts";

export interface SystemRolePolicy {
  ownerPersonId: string;
  operatorPersonId: string;
  demo: boolean;
}

const OPERATIONS = [
  "correct_demo_chairman",
  "grant_root",
  "revoke_root",
  "correct_demo_and_grant_root",
] as const;
type Operation = typeof OPERATIONS[number];

interface Approval {
  id: string;
  owner_person_id: string;
  operator_person_id: string;
  operation: Operation;
  expected_version: string;
  reason: string;
  applied_at: string | null;
  valid: boolean;
}

export function systemRoleResource(
  targetId: string,
  policy: SystemRolePolicy | undefined,
  mfa: boolean,
  phase: "approve" | "apply",
): ResourceRef {
  return policy
    ? { systemRoleAccess: { ...policy, targetPersonId: targetId, mfa, phase } }
    : {};
}

function requirePrincipal(
  actor: Actor,
  targetId: string,
  policy: SystemRolePolicy | undefined,
  mfa: boolean,
  phase: "approve" | "apply",
): asserts policy is SystemRolePolicy {
  if (
    !policy ||
    !can(
      actor,
      "staff.system_roles",
      systemRoleResource(targetId, policy, mfa, phase),
    ).allow
  ) {
    throw new ApiError("FORBIDDEN");
  }
}

function readOperation(value: unknown, demo: boolean): Operation {
  const operation = OPERATIONS.find((item) => item === value);
  if (!operation) {
    throw new ApiError("VALIDATION_FAILED", "Неизвестная операция с ролями");
  }
  if (operation.startsWith("correct_demo_") && !demo) {
    throw new ApiError("FORBIDDEN");
  }
  return operation;
}

export function systemRoleChanges(
  operation: Operation,
  roles: readonly StaffRole[],
) {
  const correction = operation === "correct_demo_chairman" ||
    operation === "correct_demo_and_grant_root";
  const grant = operation === "grant_root" ||
    operation === "correct_demo_and_grant_root";
  if (
    correction && (!roles.includes("chairman") || !roles.includes("tech_admin"))
  ) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "Для исправления нужны действующие назначения председателя и техадминистратора",
    );
  }
  const remove: StaffRole[] = correction ? ["chairman"] : [];
  const add: StaffRole[] = correction && !roles.includes("administrator")
    ? ["administrator"]
    : [];
  if (grant && !roles.includes("root_admin")) add.push("root_admin");
  if (operation === "revoke_root") remove.push("root_admin");
  return { add, remove };
}

async function refreshPrincipals(
  deps: StaffDeps,
  exec: DbExecutor,
  actor: Actor,
  targetId: string,
  policy: SystemRolePolicy,
) {
  for (
    const id of [...new Set([actor.person.id, targetId, policy.ownerPersonId])]
      .sort()
  ) {
    await deps.admin.lockPerson(exec, id);
  }
  const profile = await deps.admin.getProfile(exec, actor.profile.id);
  if (!profile || profile.archivedAt) throw new ApiError("FORBIDDEN");
  const fresh = await buildActorForProfile(
    deps.admin,
    exec,
    profile,
    new Date(),
  );
  const target = await deps.admin.getPerson(exec, targetId);
  if (
    !target || target.status !== "active" ||
    target.isTest !== fresh.person.isTest ||
    !await deps.admin.hasActiveProfile(exec, targetId)
  ) {
    throw new ApiError("NOT_FOUND");
  }
  return { fresh, target };
}

export async function approveSystemRoleChange(
  deps: StaffDeps,
  actor: Actor,
  targetId: string,
  policy: SystemRolePolicy | undefined,
  mfa: boolean,
  input: Record<string, unknown>,
  key: unknown,
) {
  requirePrincipal(actor, targetId, policy, mfa, "approve");
  const operation = readOperation(input.operation, policy.demo);
  const reason = content(input.reason, "причину изменения ролей");
  const expectedVersion = input.expected_version;
  if (
    typeof expectedVersion !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedVersion)
  ) {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия перечня ролей");
  }
  return deps.db.transaction(async (exec) => {
    const { fresh } = await refreshPrincipals(
      deps,
      exec,
      actor,
      targetId,
      policy,
    );
    requirePrincipal(fresh, targetId, policy, mfa, "approve");
    return idempotent(
      exec,
      fresh,
      `staff:${targetId}:approve-system-roles`,
      key,
      { operation, reason, expectedVersion },
      async () => {
        const rows = await listStaffAssignments(deps, exec, targetId);
        const version = await staffRoleVersion(rows);
        if (version !== expectedVersion) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const before = currentRoles(rows, new Date());
        const changes = systemRoleChanges(operation, before);
        const [approval] = await exec.query<{ id: string }>(
          `insert into system_role_approval
          (person_id, owner_person_id, operator_person_id, operation, expected_version, reason)
          values ($1,$2,$3,$4,$5,$6) returning id`,
          [
            targetId,
            fresh.person.id,
            policy.operatorPersonId,
            operation,
            version,
            reason,
          ],
        );
        if (!approval) throw new ApiError("INTERNAL");
        await recordAudit(
          deps,
          exec,
          fresh,
          "staff.roles.approved",
          "person",
          targetId,
          [],
          { roles: before },
          {
            approval_id: approval.id,
            operation,
            changes,
            operator_person_id: policy.operatorPersonId,
          },
          reason,
        );
        return {
          id: approval.id,
          operation,
          changes,
          expected_version: version,
        };
      },
    );
  });
}

export async function applySystemRoleChange(
  deps: StaffDeps,
  actor: Actor,
  targetId: string,
  policy: SystemRolePolicy | undefined,
  mfa: boolean,
  approvalId: string,
  key: unknown,
) {
  requirePrincipal(actor, targetId, policy, mfa, "apply");
  return deps.db.transaction(async (exec) => {
    const { fresh, target } = await refreshPrincipals(
      deps,
      exec,
      actor,
      targetId,
      policy,
    );
    requirePrincipal(fresh, targetId, policy, mfa, "apply");
    const owner = await deps.admin.getPerson(exec, policy.ownerPersonId);
    if (
      owner?.status !== "active" || owner.isTest !== fresh.person.isTest ||
      !await deps.admin.hasActiveProfile(exec, policy.ownerPersonId)
    ) {
      throw new ApiError("FORBIDDEN");
    }
    return idempotent(
      exec,
      fresh,
      `staff:${targetId}:apply-system-roles`,
      key,
      { approvalId },
      async () => {
        const [approval] = await exec.query<Approval>(
          `select id,owner_person_id,operator_person_id,operation,expected_version,reason,applied_at,
           approved_at > now() - interval '30 minutes' as valid
         from system_role_approval where id=$1 and person_id=$2 for update`,
          [approvalId, targetId],
        );
        if (
          !approval || approval.owner_person_id !== policy.ownerPersonId ||
          approval.operator_person_id !== fresh.person.id
        ) throw new ApiError("NOT_FOUND");
        if (approval.applied_at || !approval.valid) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const operation = readOperation(approval.operation, policy.demo);
        await exec.query(
          "select id from staff_assignment where person_id=$1 order by id for update",
          [targetId],
        );
        const rows = await listStaffAssignments(deps, exec, targetId);
        if (await staffRoleVersion(rows) !== approval.expected_version) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const now = new Date();
        const before = currentRoles(rows, now);
        const { add, remove } = systemRoleChanges(operation, before);
        let revoked = false;
        for (const row of rows) {
          if (row.status === "active" && remove.includes(row.role)) {
            await deps.admin.revokeAssignment(exec, row.id, fresh.person.id);
            revoked = true;
          }
        }
        for (const role of add) {
          await deps.admin.insertAssignment(exec, {
            personId: targetId,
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
        const updated = await listStaffAssignments(deps, exec, targetId);
        const after = currentRoles(updated, now);
        if (revoked || add.includes("root_admin")) {
          await deps.admin.revokeSessionsForPerson(
            exec,
            targetId,
            approval.reason,
            now,
          );
        }
        await recordAudit(
          deps,
          exec,
          fresh,
          "staff.roles.changed",
          "person",
          targetId,
          [],
          { roles: before },
          {
            roles: after,
            operation,
            approval_id: approval.id,
            owner_person_id: owner.id,
          },
          approval.reason,
        );
        if (revoked || add.length) {
          await notifyRoleChange(
            exec,
            fresh,
            targetId,
            before,
            after,
            approval.reason,
            `staff:system:${approval.id}`,
            target.isTest,
          );
        }
        await exec.query(
          "update system_role_approval set applied_at=now() where id=$1",
          [approval.id],
        );
        return {
          id: targetId,
          roles: after,
          version: await staffRoleVersion(updated),
        };
      },
    );
  });
}
