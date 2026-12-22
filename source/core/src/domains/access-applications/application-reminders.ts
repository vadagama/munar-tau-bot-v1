import { enqueueNoticeBatch, type Notice } from "../notifications/service.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { checkTimerContract } from "../timing/contracts.ts";

export async function sweepApplicationReminders(deps: RegistryDeps, deadline: number) {
  const timers = await deps.db.query<{ id: string; entity_id: string }>(
    `select id,entity_id from timer
      where stage in ('access-application:author','access-application:manager') and state='pending'
        and due_at<=now() order by due_at,id limit 20`,
  );
  let count = 0;
  for (const timer of timers) {
    if (Date.now() >= deadline) break;
    const fired = await deps.db.transaction(async exec => {
      const [app] = await exec.query<{
        state: string; number: string; author_person_id: string; is_test: boolean; result_version: number;
      }>(
        `select state,number,author_person_id,is_test,result_version
         from access_application where id=$1 for update skip locked`, [timer.entity_id],
      );
      if (!app) return false;
      const [due] = await exec.query<{ stage: string; rule_version_id: string }>(
        "select stage,rule_version_id from timer where id=$1 and state='pending' and due_at<=now() for update", [timer.id],
      );
      if (!due) return false;
      if (app.state !== "awaiting_confirmation") {
        await exec.query("update timer set state='canceled' where id=$1", [timer.id]);
        return false;
      }
      const manager = due.stage === "access-application:manager";
      await checkTimerContract(exec, due.rule_version_id, manager ? "request_admin_close_wait" : "author_reminder");
      const recipients = manager ? await exec.query<{ person_id: string }>(
        `select distinct a.person_id from staff_assignment a join person n on n.id=a.person_id
         where n.is_test=$1 and n.status='active' and a.status='active'
           and a.role in ('root_admin','chairman','administrator','deputy')
           and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now())`,
        [app.is_test],
      ) : [{ person_id: app.author_person_id }];
      const notices: Notice[] = recipients.map(({person_id}) => ({
        personId: person_id, key: `access-application:${timer.entity_id}:${app.result_version}:${due.stage}:${person_id}`,
        accessApplicationId: timer.entity_id, accessApplicationManager: manager, isTest: app.is_test, type: "access_application",
        audience: manager ? "staff" : "resident", bot: manager ? "worker" : "resident",
        template: manager ? "notices.access_application.check_result" : "notices.access_application.remind_author",
        vars: { number: app.number },
      }));
      await enqueueNoticeBatch(exec, notices);
      await exec.query("update timer set state='fired',fired_at=now() where id=$1", [timer.id]);
      return true;
    });
    if (fired) count++;
  }
  return count;
}
