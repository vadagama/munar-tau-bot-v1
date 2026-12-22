import { expect, it } from "vitest";
import {
  MemoryAdminRepo,
  MemoryAuditRepo,
  MemoryDb,
} from "../../testing/memory.ts";
import { saveStaffRoles, staffDetail, staffList } from "./staff.ts";
import { buildActorForProfile } from "./actor-service.ts";
import { noticeAllowed } from "../notifications/service.ts";
import { authorizeRoleChange } from "./staff-policy.ts";
import { applySystemRoleChange, approveSystemRoleChange } from "./system-roles.ts";
import { demoTechAdminDeadline, expireDemoTechAdmins, grantDemoTechAdmin } from "./demo-tech-admin.ts";
class StaffTestDb extends MemoryDb {
  keys = new Map<string, { request_hash: string; response: unknown }>();
  approval: Record<string, unknown> | undefined;
  expiredDemoAssignments: { id: string; person_id: string; valid_until: string }[] = [];
  temporaryOperatorGrant?: { assignmentId: string; ownerId: string };
  override async query<T>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> {
    if (sql.startsWith("insert into outbox(")) return super.query(sql, params);
    if (sql.startsWith("select request_hash,response")) {
      return (this.keys.has(String(params[0]))
        ? [this.keys.get(String(params[0]))]
        : []) as T[];
    }
    if (sql.startsWith("insert into idempotency_key")) {
      this.keys.set(String(params[0]), {
        request_hash: String(params[2]),
        response: params[3],
      });
    }
    if (sql.startsWith("insert into system_role_approval")) {
      const [person_id, owner_person_id, operator_person_id, operation, expected_version, reason] = params;
      this.approval = {
        id: "approval", person_id, owner_person_id, operator_person_id, operation,
        expected_version, reason, applied_at: null, valid: true,
      };
      return [{ id: "approval" }] as T[];
    }
    if (sql.includes("from system_role_approval")) {
      return this.approval && params[0] === this.approval.id && params[1] === this.approval.person_id
        ? [this.approval] as T[]
        : [];
    }
    if (sql.startsWith("update system_role_approval") && this.approval) {
      this.approval.applied_at = new Date().toISOString();
    }
    if (sql.includes("update staff_assignment assignment set status='revoked'")) {
      return this.expiredDemoAssignments.splice(0) as T[];
    }
    if (sql.includes("and action=$2 and actor_person_id=$3")) {
      return this.temporaryOperatorGrant?.assignmentId === params[0] &&
          this.temporaryOperatorGrant?.ownerId === params[2] ? [{ id: 123 }] as T[] : [];
    }
    return [];
  }
}
async function setup(managerRole: "chairman" | "tech_admin" = "chairman") {
  const admin = new MemoryAdminRepo(),
    db = new StaffTestDb(),
    audit = new MemoryAuditRepo();
  for (const id of ["chair", "worker"]) {
    admin.persons.set(id, {
      id,
      fullName: id,
      phoneE164: "+70000000000",
      status: "active",
      isTest: true,
      comment: null,
    });
    admin.profiles.set(`profile-${id}`, {
      id: `profile-${id}`,
      personId: id,
      telegramUserId: "-1",
      supabaseUserId: null,
      language: "ru",
      isTest: true,
      archivedAt: null,
    });
    await admin.insertAssignment(db, {
      personId: id,
      role: id === "chair" ? managerRole : "executor",
      financialRights: false,
      registryExportRights: false,
      regulationsRights: false,
      scopeBuildingIds: [],
      assignedByPersonId: "chair",
      validFrom: null,
      validUntil: null,
    });
  }
  const actor = await buildActorForProfile(
    admin,
    db,
    admin.profiles.get("profile-chair")!,
    new Date(),
  );
  const deps = { admin, db, audit };
  const card = await staffDetail(deps, actor, "worker");
  return { deps, actor, card, admin, db, audit };
}

it("владелец Frankfurt выдаёт tech_admin другому профилю до полуночи и сохраняет обычные роли", async () => {
  const h = await setup("tech_admin");
  const date = () => new Date("2026-12-21T13:50:00Z");
  const input = {
    valid_until: "2026-12-22T00:00:00+05:00",
    expected_version: h.card.version,
    reason: "Временный доступ оператора демостенда",
  };
  await expect(grantDemoTechAdmin(h.deps, h.actor, "worker", undefined, input, "grant", date))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(grantDemoTechAdmin(h.deps, h.actor, "chair", "chair", input, "grant", date))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const inherited = {
    ...h.actor,
    assignments: h.actor.assignments.map((assignment) => ({ ...assignment, inherited: true })),
  };
  await expect(grantDemoTechAdmin(h.deps, inherited, "worker", "chair", input, "grant", date))
    .rejects.toMatchObject({ code: "FORBIDDEN" });

  const granted = await grantDemoTechAdmin(h.deps, h.actor, "worker", "chair", input, "grant", date);
  expect(granted).toMatchObject({ roles: ["executor", "tech_admin"], valid_until: "2026-12-21T19:00:00.000Z" });
  expect(await grantDemoTechAdmin(h.deps, h.actor, "worker", "chair", input, "grant", date)).toEqual(granted);
  expect(h.audit.entries).toMatchObject([{ action: "tech.staff.demo_tech_admin.granted", actorPersonId: "chair" }]);
  expect(h.db.outbox).toHaveLength(1);

  const actorAtDeadline = await buildActorForProfile(
    h.admin, h.db, h.admin.profiles.get("profile-worker")!, new Date(granted.valid_until),
  );
  expect(actorAtDeadline.assignedRoles).toEqual(["executor"]);
  h.db.expiredDemoAssignments.push({ id: granted.id, person_id: "worker", valid_until: granted.valid_until });
  expect(await expireDemoTechAdmins(h.deps)).toBe(1);
  expect(await expireDemoTechAdmins(h.deps)).toBe(0);
  expect(h.audit.entries[1]).toMatchObject({
    action: "tech.staff.demo_tech_admin.expired", actorPersonId: null, entityId: granted.id,
  });
});

it("доступ не выдаётся на прошлое время и дольше конца текущего дня по Алматы", () => {
  const now = new Date("2026-12-21T13:50:00Z");
  expect(() => demoTechAdminDeadline("2026-12-21T13:50:00Z", now)).toThrow();
  expect(() => demoTechAdminDeadline("2026-12-21T19:00:00.001Z", now)).toThrow();
  expect(demoTechAdminDeadline("2026-12-22T00:00:00+05:00", now)).toBe("2026-12-21T19:00:00.000Z");
});

async function setupSystemRoles() {
  const h = await setup("tech_admin");
  const targetId = "worker";
  const operatorId = "operator";
  h.admin.persons.set(operatorId, { ...h.admin.persons.get("chair")!, id: operatorId });
  h.admin.profiles.set("profile-operator", {
    ...h.admin.profiles.get("profile-chair")!, id: "profile-operator", personId: operatorId,
  });
  const seed = [...h.admin.assignments.values()].find((a) => a.role === "tech_admin")!;
  const unrelated = [...h.admin.assignments.values()].find((a) => a.role === "executor")!;
  await h.admin.revokeAssignment(h.db, unrelated.id, "chair");
  await h.admin.insertAssignment(h.db, { ...seed, assignedByPersonId: "chair", personId: operatorId });
  const techId = await h.admin.insertAssignment(h.db, { ...seed, assignedByPersonId: "chair", personId: targetId });
  await h.admin.insertAssignment(h.db, { ...seed, assignedByPersonId: "chair", personId: targetId, role: "chairman" });
  const operator = await buildActorForProfile(h.admin, h.db, h.admin.profiles.get("profile-operator")!, new Date());
  const policy = { demo: true, ownerPersonId: "chair", operatorPersonId: operatorId };
  const target = await staffDetail(h.deps, h.actor, targetId);
  const input = {
    operation: "correct_demo_and_grant_root",
    reason: "Исправление назначения на демостенде",
    expected_version: target.version,
  };
  return { ...h, targetId, techId, operator, policy, input };
}

it("владелец подтверждает исправление, отдельный оператор применяет его один раз с аудитом и отзывом сеанса", async () => {
  const h = await setupSystemRoles();
  await h.admin.ensureAccessSession(h.db, "target-session", "profile-worker", new Date());
  const approval = await approveSystemRoleChange(h.deps, h.actor, h.targetId, h.policy, false, h.input, "approve");
  await expect(applySystemRoleChange(h.deps, h.actor, h.targetId, h.policy, false, approval.id, "apply"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const saved = await applySystemRoleChange(h.deps, h.operator, h.targetId, h.policy, false, approval.id, "apply");
  expect(saved.roles).toEqual(["administrator", "root_admin", "tech_admin"]);
  expect(h.admin.assignments.get(h.techId)).toMatchObject({ role: "tech_admin", status: "active" });
  expect(h.admin.sessions.get("target-session")?.revokedAt).toBeTruthy();
  expect(h.audit.entries).toMatchObject([
    { action: "staff.roles.approved", actorPersonId: "chair" },
    { action: "staff.roles.changed", actorPersonId: "operator" },
  ]);
  expect(h.db.outbox).toHaveLength(1);
  expect(await applySystemRoleChange(h.deps, h.operator, h.targetId, h.policy, false, approval.id, "apply")).toEqual(saved);
  await expect(applySystemRoleChange(h.deps, h.operator, h.targetId, h.policy, false, approval.id, "another-key"))
    .rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });
  expect(h.audit.entries).toHaveLength(2);
});

it("системная правка отклоняет самоназначение, устаревшую версию и изменение контура", async () => {
  const h = await setupSystemRoles();
  await expect(approveSystemRoleChange(h.deps, h.actor, h.targetId,
    { ...h.policy, operatorPersonId: h.targetId }, false, h.input, "self"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(approveSystemRoleChange(h.deps, h.actor, h.targetId,
    { ...h.policy, demo: false }, true, h.input, "production"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const approval = await approveSystemRoleChange(h.deps, h.actor, h.targetId, h.policy, false, h.input, "approve");
  await h.admin.revokeAssignment(h.db, h.techId, "chair");
  await expect(applySystemRoleChange(h.deps, h.operator, h.targetId, h.policy, false, approval.id, "stale"))
    .rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });
  expect(h.db.outbox).toHaveLength(0);
});

it("закрытие временного доступа меняет роли владельца и оператора одной подтверждённой операцией", async () => {
  const h = await setupSystemRoles();
  const seed = [...h.admin.assignments.values()].find((row) => row.personId === "chair")!;
  const previousOperator = [...h.admin.assignments.values()].find((row) => row.personId === "operator")!;
  await h.admin.revokeAssignment(h.db, previousOperator.id, "chair");
  const tempId = await h.admin.insertAssignment(h.db, {
    ...seed, personId: "operator", assignedByPersonId: "chair",
    validUntil: new Date(Date.now() + 120_000).toISOString(),
  });
  h.db.temporaryOperatorGrant = { assignmentId: tempId, ownerId: "chair" };
  for (const role of ["chairman", "root_admin"] as const) {
    await h.admin.insertAssignment(h.db, { ...seed, role, assignedByPersonId: "chair" });
  }
  const owner = await buildActorForProfile(h.admin, h.db, h.admin.profiles.get("profile-chair")!, new Date());
  const operator = await buildActorForProfile(h.admin, h.db, h.admin.profiles.get("profile-operator")!, new Date());
  await h.admin.ensureAccessSession(h.db, "owner-session", "profile-chair", new Date());
  await h.admin.ensureAccessSession(h.db, "operator-session", "profile-operator", new Date());
  const ownerVersion = (await staffDetail(h.deps, owner, "chair")).version;
  const operatorVersion = (await staffDetail(h.deps, owner, "operator")).version;
  const approvalInput = {
    operation: "correct_demo_owner_and_close_operator",
    expected_version: ownerVersion, operator_expected_version: operatorVersion,
    reason: "Закрытие временного доступа после настройки Frankfurt",
  };
  await expect(approveSystemRoleChange(h.deps, owner, "chair", h.policy, false,
    { ...approvalInput, operator_expected_version: "0".repeat(64) }, "stale"))
    .rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });
  const approval = await approveSystemRoleChange(h.deps, owner, "chair", h.policy, false, approvalInput, "approve");
  await expect(applySystemRoleChange(h.deps, owner, "chair", h.policy, false, approval.id, "self"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const result = await applySystemRoleChange(h.deps, operator, "chair", h.policy, false, approval.id, "apply");
  expect(result).toMatchObject({
    roles: ["administrator", "root_admin"], operator_roles: [], audit_id: 2, operator_audit_id: 3,
  });
  expect(h.admin.assignments.get(tempId)?.status).toBe("revoked");
  expect(h.admin.persons.get("operator")?.status).toBe("active");
  expect(h.admin.sessions.get("owner-session")?.revokedAt).toBeTruthy();
  expect(h.admin.sessions.get("operator-session")?.revokedAt).toBeTruthy();
  expect(h.audit.entries.map((entry) => entry.action)).toEqual([
    "staff.roles.approved", "staff.roles.changed", "tech.staff.demo_tech_admin.revoked",
  ]);
  expect(h.db.outbox).toHaveLength(2);
});

it("выдача и отзыв Root Admin в рабочей среде требуют второго фактора", async () => {
  const h = await setupSystemRoles();
  for (const person of h.admin.persons.values()) person.isTest = false;
  for (const profile of h.admin.profiles.values()) profile.isTest = false;
  const actor = await buildActorForProfile(h.admin, h.db, h.admin.profiles.get("profile-chair")!, new Date());
  const operator = await buildActorForProfile(h.admin, h.db, h.admin.profiles.get("profile-operator")!, new Date());
  const policy = { ...h.policy, demo: false };
  await expect(approveSystemRoleChange(h.deps, actor, h.targetId, policy, true, h.input, "correct"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const grant = { ...h.input, operation: "grant_root" };
  await expect(approveSystemRoleChange(h.deps, actor, h.targetId, policy, false, grant, "grant"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const approval = await approveSystemRoleChange(h.deps, actor, h.targetId, policy, true, grant, "grant");
  await expect(applySystemRoleChange(h.deps, operator, h.targetId, policy, false, approval.id, "apply"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  const granted = await applySystemRoleChange(h.deps, operator, h.targetId, policy, true, approval.id, "apply");
  expect(granted.roles).toContain("root_admin");
  const revoke = await approveSystemRoleChange(h.deps, actor, h.targetId, policy, true,
    { ...h.input, operation: "revoke_root", expected_version: granted.version }, "revoke");
  const revoked = await applySystemRoleChange(h.deps, operator, h.targetId, policy, true, revoke.id, "apply-revoke");
  expect(revoked.roles).toEqual(["chairman", "tech_admin"]);
});
it("замена ролей сохраняет историю, аудит и одно уведомление; повтор не дублирует", async () => {
  const h = await setup(),
    input = {
      roles: ["duty"],
      reason: "Дежурство",
      expected_version: h.card.version,
    };
  const saved = await saveStaffRoles(
    h.deps,
    h.actor,
    "worker",
    input,
    "change",
  );
  expect(saved.roles).toEqual(["duty"]);
  expect(await saveStaffRoles(h.deps, h.actor, "worker", input, "change"))
    .toEqual(saved);
  expect(
    [...h.admin.assignments.values()].filter((a) => a.personId === "worker"),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ role: "executor", status: "revoked" }),
      expect.objectContaining({ role: "duty", status: "active" }),
    ]),
  );
  expect(h.audit.entries).toHaveLength(1);
  expect(h.audit.entries[0]).toMatchObject({
    action: "staff.roles.changed",
    reason: "Дежурство",
  });
  expect(h.db.outbox).toHaveLength(1);
  const notice = JSON.parse(String((h.db.outbox[0] as unknown[])[0]));
  expect(notice).toMatchObject({
    personId: "worker",
    audience: "personal",
    type: "staff.roles",
    bot: "worker",
    isTest: true,
    template: "notices.staff.roles_changed",
  });
});
it("снятие последней роли сохраняет профиль жителя и личную доставку уведомления", async () => {
  const h = await setup();
  await saveStaffRoles(h.deps, h.actor, "worker", {
    roles: [],
    reason: "Прекращение работы",
    expected_version: h.card.version,
  }, "remove");
  expect(h.admin.persons.get("worker")?.status).toBe("active");
  expect(h.admin.profiles.get("profile-worker")?.archivedAt).toBeNull();
  const recipient = await buildActorForProfile(
    h.admin,
    h.db,
    h.admin.profiles.get("profile-worker")!,
    new Date(),
  );
  expect(recipient.assignments).toHaveLength(0);
  expect(
    await noticeAllowed(h.db, recipient, {
      type: "staff.roles",
      audience: "personal",
      isTest: true,
    }),
  ).toBe(true);
  expect(h.db.outbox).toHaveLength(1);
});
it("устаревшая версия и незарегистрированный пользователь не меняют роли и не создают уведомления", async () => {
  const h = await setup();
  await expect(
    saveStaffRoles(h.deps, h.actor, "worker", {
      roles: ["duty"],
      reason: "Правка",
      expected_version: "stale",
    }, "stale"),
  ).rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });
  h.admin.profiles.delete("profile-worker");
  await expect(
    saveStaffRoles(h.deps, h.actor, "worker", {
      roles: ["duty"],
      reason: "Правка",
      expected_version: h.card.version,
    }, "unregistered"),
  ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(h.audit.entries).toHaveLength(0);
  expect(h.db.outbox).toHaveLength(0);
});
it("повторно проверяет полномочия инициатора и запрещает самоповышение/системные роли", async () => {
  const h = await setup();
  expect(() =>
    authorizeRoleChange(h.actor, "chair", ["chairman"], ["administrator"])
  ).toThrow();
  expect(() =>
    authorizeRoleChange(h.actor, "worker", ["executor"], ["tech_admin"])
  ).toThrow();
  for (const row of h.admin.assignments.values()) {
    if (row.personId === "chair") row.status = "revoked";
  }
  await expect(
    saveStaffRoles(h.deps, h.actor, "worker", {
      roles: ["duty"],
      reason: "Правка",
      expected_version: h.card.version,
    }, "revoked"),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(h.db.outbox).toHaveLength(0);
});

it("архивная персона не читает каталог сотрудника по сохранённой роли",async()=>{
 const h=await setup();
 await expect(staffDetail(h.deps,{...h.actor,person:{...h.actor.person,status:"archived"}},"worker")).rejects.toMatchObject({code:"FORBIDDEN"});
});

it("ROL-05: техадмин назначает председателя, сохраняя остальные назначения и идемпотентность", async () => {
  const h = await setup("tech_admin");
  expect(await staffList(h.deps, h.actor)).toMatchObject({ available_roles: ["chairman"], can_edit: true });
  expect(h.card).toMatchObject({ can_edit: true, can_remove: false, available_roles: ["chairman"] });
  const scheduled = await h.admin.insertAssignment(h.db, {
    personId: "worker", role: "deputy", financialRights: false, registryExportRights: false,
    regulationsRights: false, scopeBuildingIds: [], validFrom: "2100-01-01", validUntil: null,
    assignedByPersonId: "chair",
  });
  const card = await staffDetail(h.deps, h.actor, "worker");
  const input = { roles: ["executor", "chairman"], reason: "Протокол № 12 от 10.12.2026", expected_version: card.version };
  for (const roles of [["chairman"], ["chairman", "executor", "finance"], ["finance"], []]) {
    await expect(saveStaffRoles(h.deps, h.actor, "worker", { ...input, roles }, "denied"))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
  }
  const saved = await saveStaffRoles(h.deps, h.actor, "worker", input, "appoint");
  expect(saved.roles).toEqual(["chairman", "executor"]);
  expect(h.admin.assignments.get(scheduled)).toMatchObject({ status: "active", validFrom: "2100-01-01" });
  expect(await saveStaffRoles(h.deps, h.actor, "worker", input, "appoint")).toEqual(saved);
  expect(h.audit.entries).toHaveLength(1);
  expect(h.audit.entries[0]).toMatchObject({ reason: input.reason, after: { roles: saved.roles } });
  expect(h.db.outbox).toHaveLength(1);
  await expect(saveStaffRoles(h.deps, h.actor, "worker", { ...input, roles: ["executor"], expected_version: saved.version }, "revoke"))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("ROL-05: действующий председатель, самоназначение и отсутствие системного права исключают назначение", async () => {
  const h = await setup("tech_admin");
  const input = { roles: ["chairman", "executor"], reason: "Протокол", expected_version: h.card.version };
  await expect(saveStaffRoles(h.deps, h.actor, "chair", input, "self")).rejects.toMatchObject({ code: "FORBIDDEN" });
  const emulated = { ...h.actor, emulation: { sessionId: "emu", realPersonId: "chair", realProfileId: "profile-chair" } };
  expect((await staffList(h.deps, emulated)).available_roles).not.toContain("chairman");
  await expect(saveStaffRoles(h.deps, emulated, "worker", input, "emulated")).rejects.toMatchObject({ code: "FORBIDDEN" });
  const original = h.db.query.bind(h.db);
  h.db.query = async <T>(sql: string, params: readonly unknown[] = []) =>
    sql.includes("where a.role='chairman'") ? [{} as T] : original<T>(sql, params);
  expect(await staffList(h.deps, h.actor)).toMatchObject({ chairman_occupied: true });
  await expect(saveStaffRoles(h.deps, h.actor, "worker", input, "occupied")).rejects.toThrow(/уже есть назначение/);
  const normal = await setup();
  expect((await staffList(normal.deps, normal.actor)).available_roles).not.toContain("chairman");
  await expect(saveStaffRoles(normal.deps, normal.actor, "worker", input, "non-system")).rejects.toMatchObject({ code: "FORBIDDEN" });
  for (const row of h.admin.assignments.values()) {
    if (row.role === "tech_admin") row.status = "revoked";
  }
  await expect(saveStaffRoles(h.deps, h.actor, "worker", input, "revoked")).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(h.audit.entries).toHaveLength(0);
  expect(h.db.outbox).toHaveLength(0);
});
