import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import { isAssignmentEffective } from "../../pdp/actor.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor, ResourceRef, StaffRole } from "../../pdp/types.ts";
import { buildAuditInput } from "../audit/entry.ts";
import { content } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { recordAudit } from "../registry/service.ts";
import { buildActorForProfile } from "./actor-service.ts";
import { DEMO_TECH_ADMIN_GRANTED } from "./demo-tech-admin.ts";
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

const CLOSE_DEMO_OPERATOR = "correct_demo_owner_and_close_operator";
const OPERATIONS = [
  "correct_demo_chairman",
  "grant_root",
  "revoke_root",
  "correct_demo_and_grant_root",
  CLOSE_DEMO_OPERATOR,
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
    operation === "correct_demo_and_grant_root" ||
    operation === CLOSE_DEMO_OPERATOR;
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
  if (operation === CLOSE_DEMO_OPERATOR) {
    if (!roles.includes("root_admin")) {
      throw new ApiError(
        "VALIDATION_FAILED",
        "Нужно действующее назначение Root Admin владельца",
      );
    }
    remove.push("tech_admin");
  }
  return { add, remove };
}

async function temporaryOperator(
  deps: StaffDeps,
  exec: DbExecutor,
  policy: SystemRolePolicy,
  targetId: string,
  now: Date,
) {
  if (targetId !== policy.ownerPersonId) throw new ApiError("FORBIDDEN");
  const rows = await listStaffAssignments(deps, exec, policy.operatorPersonId);
  const relevant = rows.filter((row) =>
    row.status === "active" &&
    (row.validUntil === null || Date.parse(row.validUntil) > now.getTime())
  );
  const [role] = relevant;
  if (
    relevant.length !== 1 || !role || role.role !== "tech_admin" ||
    !role.validUntil || !isAssignmentEffective(role, now)
  ) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "У оператора должно быть одно действующее временное назначение",
    );
  }
  const [grant] = await exec.query<{ id: number }>(
    `select id from audit_log
     where entity_type='staff_assignment' and entity_id=$1
       and action=$2 and actor_person_id=$3 limit 1`,
    [role.id, DEMO_TECH_ADMIN_GRANTED, policy.ownerPersonId],
  );
  if (!grant) {
    throw new ApiError(
      "FORBIDDEN",
      "Операция закрывает только временное назначение Frankfurt",
    );
  }
  return { role, version: await staffRoleVersion(rows) };
}

async function refreshPrincipals(
  deps: StaffDeps,
  exec: DbExecutor,
  actor: Actor,
  targetId: string,
  policy: SystemRolePolicy,
  includesOperator = false,
) {
  const participants = [actor.person.id, targetId, policy.ownerPersonId];
  if (includesOperator) participants.push(policy.operatorPersonId);
  for (
    const id of [...new Set(participants)].sort()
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
  const operatorVersion = operation === CLOSE_DEMO_OPERATOR
    ? input.operator_expected_version
    : undefined;
  if (
    typeof expectedVersion !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedVersion)
  ) {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия перечня ролей");
  }
  if (
    operation === CLOSE_DEMO_OPERATOR &&
    (typeof operatorVersion !== "string" ||
      !/^[a-f0-9]{64}$/.test(operatorVersion))
  ) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "Нужна версия перечня ролей оператора",
    );
  }
  return deps.db.transaction(async (exec) => {
    const { fresh } = await refreshPrincipals(
      deps,
      exec,
      actor,
      targetId,
      policy,
      operation === CLOSE_DEMO_OPERATOR,
    );
    requirePrincipal(fresh, targetId, policy, mfa, "approve");
    return idempotent(
      exec,
      fresh,
      `staff:${targetId}:approve-system-roles`,
      key,
      operatorVersion === undefined
        ? { operation, reason, expectedVersion }
        : { operation, reason, expectedVersion, operatorVersion },
      async () => {
        const rows = await listStaffAssignments(deps, exec, targetId);
        const version = await staffRoleVersion(rows);
        if (version !== expectedVersion) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const now = new Date();
        const before = currentRoles(rows, now);
        const changes = systemRoleChanges(operation, before);
        const operator = operation === CLOSE_DEMO_OPERATOR
          ? await temporaryOperator(deps, exec, policy, targetId, now)
          : undefined;
        if (operator && operator.version !== operatorVersion) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
        const approvedVersion = operator
          ? `${version}:${operator.version}`
          : version;
        const [approval] = await exec.query<{ id: string }>(
          `insert into system_role_approval
          (person_id, owner_person_id, operator_person_id, operation, expected_version, reason)
          values ($1,$2,$3,$4,$5,$6) returning id`,
          [
            targetId,
            fresh.person.id,
            policy.operatorPersonId,
            operation,
            approvedVersion,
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
            ...(operator
              ? { operator_changes: { add: [], remove: ["tech_admin"] } }
              : {}),
          },
          reason,
        );
        return {
          id: approval.id,
          operation,
          changes,
          expected_version: version,
          ...(operator
            ? { operator_changes: { add: [], remove: ["tech_admin"] } }
            : {}),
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
        const closing = operation === CLOSE_DEMO_OPERATOR;
        await exec.query(
          "select id from staff_assignment where person_id=any($1::uuid[]) order by person_id,id for update",
          [closing ? [targetId, fresh.person.id] : [targetId]],
        );
        const rows = await listStaffAssignments(deps, exec, targetId);
        const now = new Date();
        const operator = closing
          ? await temporaryOperator(deps, exec, policy, targetId, now)
          : undefined;
        const ownerVersion = await staffRoleVersion(rows);
        const currentVersion = operator
          ? `${ownerVersion}:${operator.version}`
          : ownerVersion;
        if (currentVersion !== approval.expected_version) {
          throw new ApiError("CONCURRENT_MODIFICATION");
        }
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
        const ownerAudit = await deps.audit.append(
          exec,
          buildAuditInput(fresh, {
            action: "staff.roles.changed",
            entityType: "person",
            entityId: targetId,
            buildingIds: [],
            before: { roles: before },
            after: {
              roles: after,
              operation,
              approval_id: approval.id,
              owner_person_id: owner.id,
            },
            reason: approval.reason,
          }),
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
        let operatorAuditId: number | undefined;
        if (operator) {
          if (
            !await deps.admin.revokeAssignment(
              exec,
              operator.role.id,
              fresh.person.id,
            )
          ) {
            throw new ApiError("CONCURRENT_MODIFICATION");
          }
          const remaining = currentRoles(
            await listStaffAssignments(deps, exec, fresh.person.id),
            now,
          );
          if (remaining.length) throw new ApiError("CONCURRENT_MODIFICATION");
          await deps.admin.revokeSessionsForPerson(
            exec,
            fresh.person.id,
            approval.reason,
            now,
          );
          const entry = await deps.audit.append(
            exec,
            buildAuditInput(fresh, {
              action: "tech.staff.demo_tech_admin.revoked",
              entityType: "staff_assignment",
              entityId: operator.role.id,
              buildingIds: [],
              before: {
                roles: ["tech_admin"],
                valid_until: operator.role.validUntil,
              },
              after: { roles: [], status: "revoked", approval_id: approval.id },
              meta: { person_id: fresh.person.id, owner_person_id: owner.id },
              reason: approval.reason,
            }),
          );
          operatorAuditId = entry.id;
          await notifyRoleChange(
            exec,
            fresh,
            fresh.person.id,
            ["tech_admin"],
            [],
            approval.reason,
            `staff:system:${approval.id}:operator`,
            fresh.person.isTest,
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
          ...(operator
            ? {
              audit_id: ownerAudit.id,
              operator_roles: [],
              operator_audit_id: operatorAuditId,
            }
            : {}),
        };
      },
    );
  });
}
