import { isUuid } from "../../core/src/bot/text.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import type { RouteContext } from "./handlers.ts";
import type { Route } from "./handlers.ts";
import {
  saveStaffRoles,
  staffCandidates,
  staffDetail,
  staffList,
} from "../../core/src/domains/admin/staff.ts";
import {
  applySystemRoleChange,
  approveSystemRoleChange,
  systemRoleResource,
} from "../../core/src/domains/admin/system-roles.ts";
import {
  demoTechAdminResource,
  grantDemoTechAdmin,
} from "../../core/src/domains/admin/demo-tech-admin.ts";
function staffId(c: RouteContext): string {
  const id = c.params.id;
  if (!id || !isUuid(id)) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "Некорректный идентификатор пользователя",
    );
  }
  return id;
}
export const STAFF_ROUTES: readonly Route[] = [
  {
    method: "GET",
    path: "/v1/staff",
    action: "staff.read",
    evaluateAs: "effective",
    handler: async (c) => ({ body: await staffList(c.deps, c.actor) }),
  },
  {
    method: "POST",
    path: "/v1/staff/candidates/search",
    action: "staff.edit",
    evaluateAs: "effective",
    handler: async (c) => {
      if (typeof c.body.query !== "string") {
        throw new ApiError("VALIDATION_FAILED", "Укажите строку поиска");
      }
      return {
        body: { items: await staffCandidates(c.deps, c.actor, c.body.query) },
      };
    },
  },
  {
    method: "GET",
    path: "/v1/staff/:id",
    action: "staff.read",
    evaluateAs: "effective",
    handler: async (c) => ({
      body: await staffDetail(c.deps, c.actor, staffId(c)),
    }),
  },
  {
    method: "POST",
    path: "/v1/staff/:id/system-role-approvals",
    action: "staff.system_roles",
    evaluateAs: "real",
    resource: (c) => systemRoleResource(staffId(c), c.deps.systemRoles, c.mfa === true, "approve"),
    handler: async (c) => ({
      body: await approveSystemRoleChange(c.deps, c.realActor, staffId(c),
        c.deps.systemRoles, c.mfa === true, c.body, c.request.headers.get("Idempotency-Key")),
    }),
  },
  {
    method: "POST",
    path: "/v1/staff/:id/system-role-approvals/:approvalId/apply",
    action: "staff.system_roles",
    evaluateAs: "real",
    resource: (c) => systemRoleResource(staffId(c), c.deps.systemRoles, c.mfa === true, "apply"),
    handler: async (c) => {
      const approvalId = c.params.approvalId;
      if (!approvalId || !isUuid(approvalId)) {
        throw new ApiError("VALIDATION_FAILED", "Некорректный идентификатор подтверждения");
      }
      return {
        body: await applySystemRoleChange(c.deps, c.realActor, staffId(c),
          c.deps.systemRoles, c.mfa === true, approvalId, c.request.headers.get("Idempotency-Key")),
      };
    },
  },
  {
    method: "POST",
    path: "/v1/staff/:id/demo-tech-admin",
    action: "staff.demo_tech_admin.grant",
    evaluateAs: "real",
    resource: (c) => demoTechAdminResource(staffId(c), c.deps.demoTechAdminOwnerId),
    handler: async (c) => ({
      body: await grantDemoTechAdmin(
        c.deps, c.realActor, staffId(c), c.deps.demoTechAdminOwnerId, c.body,
        c.request.headers.get("Idempotency-Key"),
      ),
    }),
  },
  {
    method: "POST",
    path: "/v1/staff/:id/roles",
    action: "staff.edit",
    evaluateAs: "effective",
    handler: async (c) => ({
      body: await saveStaffRoles(
        c.deps,
        c.actor,
        staffId(c),
        c.body,
        c.request.headers.get("Idempotency-Key"),
      ),
    }),
  },
];
