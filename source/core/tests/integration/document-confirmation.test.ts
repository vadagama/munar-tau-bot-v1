import { expect, it } from "vitest";
import { describeWithDb } from "./with-db.ts";
import { SEED } from "./helpers.ts";
import type { DbClient } from "../../src/db/client.ts";
import { taskResultSnapshot } from "../../src/domains/tasks/results.ts";
import { transitionRequest } from "../../src/domains/requests/service.ts";
import { SqlAdminRepo } from "../../src/domains/admin/repo.ts";
import { SqlAuditRepo } from "../../src/domains/audit/repo.ts";
import { buildActorForProfile } from "../../src/domains/admin/actor-service.ts";
import { transitionDocumentVersion } from "../../src/domains/documents/service.ts";

async function administrator(db: DbClient) {
  await db.query("insert into staff_assignment(person_id,role) values($1,'administrator')", [SEED.testAdminPersonId]);
  const repo = new SqlAdminRepo();
  const [p] = await db.query<{ id: string }>("select id from profile where person_id=$1 and archived_at is null", [SEED.testAdminPersonId]);
  return buildActorForProfile(repo, db, (await repo.getProfile(db, p!.id))!, new Date());
}

/** Фикстура только для проверки комплекта и блокировок; сервисные переходы — documents.test.ts. */
async function fixture(db: DbClient) {
  const requestId = crypto.randomUUID(), taskId = crypto.randomUUID(), reportId = crypto.randomUUID();
  const documentId = crypto.randomUUID(), versionId = crypto.randomUUID(), fileId = crypto.randomUUID();
  await db.query("insert into request(id,number,state,author_person_id,created_by,building_id,source,description,is_test) values($1,$2,'in_work',$3,$3,$4,'admin','Проверка комплекта',true)", [requestId, `VS8-${requestId}`, SEED.testAdminPersonId, SEED.building1]);
  await db.query("insert into task(id,request_id,title,instruction,state,assignee_person_id,due_at,is_test,created_by,document_required) values($1,$2,'Работа','Проверить','accepted_admin',$3,now(),true,$4,true)", [taskId, requestId, SEED.testExecutorPersonId, SEED.testAdminPersonId]);
  await db.query("insert into task_report(id,task_id,version,performed_work,performed_at,result,created_by) values($1,$2,1,'Работа',now(),'Выполнено',$3)", [reportId, taskId, SEED.testExecutorPersonId]);
  await db.query("insert into document(id,title,kind,audience,document_date,task_id,prepared_by,reviewer_id,created_by,is_test) values($1,'Акт','act','staff',current_date,$2,$3,$4,$4,true)", [documentId, taskId, SEED.testExecutorPersonId, SEED.testAdminPersonId]);
  await db.query("insert into attachment(id,owner_type,owner_id,bucket,storage_path,filename,size_bytes,mime,status,uploaded_by) values($1,'document',$2,'internal',$3,'act.pdf',12,'application/pdf','complete',$4)", [fileId, documentId, `${documentId}/${fileId}`, SEED.testExecutorPersonId]);
  await db.query("insert into document_version(id,document_id,version,attachment_id,prepared_by,task_report_id) values($1,$2,1,$3,$4,$5)", [versionId, documentId, fileId, SEED.testExecutorPersonId, reportId]);
  await db.query("update document_version set state='on_review' where id=$1", [versionId]);
  await db.query("update document_version set state='approved',reviewed_by=$2 where id=$1", [versionId, SEED.testAdminPersonId]);
  const [o] = await db.query<{ id: string }>(`insert into document_obligation(task_id,kind,phase,basis,prepared_by,reviewer_id,rule_version_id,rule_snapshot,due_at,document_version_id,completed_at,created_by,is_test)
    values($1,'act','before_acceptance','Тестовый регламент',$2,$3,(select id from time_rule_version order by id limit 1),'{}',now(),$4,now(),$3,true) returning id`, [taskId, SEED.testExecutorPersonId, SEED.testAdminPersonId, versionId]);
  return { requestId, taskId, reportId, documentId, versionId, obligationId: o!.id };
}

async function confirmation(db: DbClient, s: Awaited<ReturnType<typeof fixture>>) {
  await db.query(`insert into time_rule_version(rule_id,version,params,reason) select id,1,'{"hours":24,"clock":"calendar"}'::jsonb,'VS-8 test fixture' from time_rule where key='request_reopen' on conflict(rule_id,version) do nothing`);
  const snapshot = await db.transaction(exec => taskResultSnapshot(exec, s.requestId));
  await db.query("insert into request_confirmation(request_id,version,payload,admin_close_after) values($1,1,$2::text::jsonb,now())", [s.requestId, JSON.stringify({ summary: "Работы завершены", ...snapshot, document_versions: [{ requirement_id: s.obligationId, document_id: s.documentId, document_version_id: s.versionId }] })]);
  const [request] = await db.query<{ version: number }>("update request set state='awaiting_confirmation',confirmation_version=1,version=version+1 where id=$1 returning version", [s.requestId]);
  return { action: "confirm_result", expected_version: request!.version, payload: { confirmation_version: 1 } };
}

describeWithDb("WRK-18: приёмка после отмены документальных обязательств", getDb => {
  it("подтверждает ранее переданный результат и сохраняет историю документа", async () => {
    const db = getDb(), s = await fixture(db), actor = await administrator(db), input = await confirmation(db, s);
    const deps = { db, audit: new SqlAuditRepo() };
    await transitionDocumentVersion(deps, actor, s.documentId, 1, "needs_fix", { expected_version: 1, reason: "Ошибка акта" }, "fix-first");
    expect(await transitionRequest(deps, actor, s.requestId, input, "confirm-after-fix")).toMatchObject({ state: "closed" });
    expect((await db.query("select state from document_version where id=$1", [s.versionId]))[0]).toMatchObject({ state: "needs_fix" });
  });
});
