import { expect, it } from "vitest";
import { acceptGateApplication, sweepGateReactions } from "../../src/domains/access-applications/gate-reaction.ts";
import { setupTaskActors } from "./tasks-helpers.ts";
import { SEED } from "./helpers.ts";
import { describeWithDb } from "./with-db.ts";

describeWithDb("ZAY-04: конкурирующие действия дежурных и обработчика сроков", getDb => {
  it("просроченную заявку принимает только резервный дежурный, повторный тик не дублирует уведомление", async () => {
    const db = getDb();
    const { deps, admin: primary, worker: reserve } = await setupTaskActors(db);
    const [gate] = await db.query<{ id: string }>("insert into access_barrier(name,active) values ('Тестовый въезд',true) returning id");
    const [app] = await db.query<{id: string; version: number}>(
      `insert into access_application(kind,state,number,author_person_id,assigned_person_id,reserve_person_id,
        barrier_id,barrier_name,building_id,is_test,plate_number,arrival_mode,submitted_at,reaction_start_at,reaction_due_at,reserve_escalation)
       values ('gate_opening','new','ТЗА-ТЕСТ-1',$1,$1,$2,$3,'Тестовый въезд',$4,true,'TEST','on_arrival',
        now()-interval '3 minutes',now()-interval '2 minutes',now()-interval '1 minute',true) returning id,version`,
      [primary.person.id, reserve.person.id, gate!.id, SEED.building1],
    );
    const { id, version } = app!;
    await expect(acceptGateApplication(deps, primary, id, version)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    const [late, ...ticks] = await Promise.allSettled([
      acceptGateApplication(deps, primary, id, version), sweepGateReactions(deps), sweepGateReactions(deps),
    ]);
    expect(late).toMatchObject({ status: "rejected", reason: { code: expect.stringMatching(/^(INVALID_TRANSITION|NOT_FOUND)$/) } });
    for (const tick of ticks) expect(tick.status).toBe("fulfilled");
    // Оба тика могут пропустить строку, пока её держит запоздалое принятие.
    await sweepGateReactions(deps);
    expect(await db.query("select assigned_person_id,state,version from access_application where id=$1", [id]))
      .toEqual([{ assigned_person_id: reserve.person.id, state: "new", version: version + 1 }]);

    const [previous, next] = await Promise.allSettled([
      acceptGateApplication(deps, primary, id, version + 1), acceptGateApplication(deps, reserve, id, version + 1),
    ]);
    expect(previous).toMatchObject({ status: "rejected", reason: { code: "NOT_FOUND" } });
    expect(next).toMatchObject({ status: "fulfilled", value: { id, state: "in_work", version: version + 2 } });
    await sweepGateReactions(deps);
    expect(await db.query("select payload->>'personId' as recipient from outbox where dedup_key=$1", ["access-application:" + id + ":reserve"]))
      .toEqual([{ recipient: reserve.person.id }]);
    expect(await db.query("select action from audit_log where entity_id=$1 order by id", [id]))
      .toEqual([{ action: "access_application.assign_reserve" }, { action: "access_application.accept" }]);
  });
});
