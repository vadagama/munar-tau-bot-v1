/// <reference types="deno" />
import { expect, it, vi } from "vitest";
import { handleWithDeps } from "../../../functions/api/index.ts";
import { handleWorker } from "../../../functions/worker-telegram/index.ts";
import { buildJwtKeys } from "../../src/auth/jwt.ts";
import { SqlAdminRepo } from "../../src/domains/admin/repo.ts";
import { SqlAssistantRepo } from "../../src/domains/assistant/repo.ts";
import { sendNotifications } from "../../src/domains/notifications/delivery.ts";
import { dispatchNotices } from "../../src/domains/notifications/service.ts";
import { createTestJwtKeyPair } from "../../src/testing/sign-jwt.ts";
import { setupTaskActors } from "./tasks-helpers.ts";
import { describeWithDb } from "./with-db.ts";

describeWithDb("ACC-01: обращение от регистрации до приёмки автором", getDb => {
  it("REQ-05, WRK-02/06/07: через API жителя, кабинета и исполнителя с доставкой в симулятор", async () => {
    const db = getDb();
    const { deps, admin, worker, premises } = await setupTaskActors(db);
    const [author] = await db.query<{ id: string }>(
      "insert into person(full_name,phone_e164,is_test) values ('Тестовый заявитель','+70000009013',true) returning id",
    );
    const authorId = author!.id;
    await db.query("insert into profile(person_id,telegram_user_id,is_test) values ($1,-9013,true)", [authorId]);
    await db.query("insert into connection(person_id,premises_id,role,basis,status) values ($1,$2,'tenant','rent','active')", [authorId, premises]);

    const signer = await createTestJwtKeyPair();
    const api = { ...deps, admin: new SqlAdminRepo(), assistant: new SqlAssistantRepo(),
      jwtKeys: await buildJwtKeys(signer.jwksJson()), cabinetOrigin: undefined };
    async function client(personId: string, endpoint: "api" | "worker-telegram") {
      const sub = crypto.randomUUID();
      const profiles = await db.query("update profile set supabase_user_id=$1 where person_id=$2 and archived_at is null and is_test returning id", [sub, personId]);
      expect(profiles).toHaveLength(1);
      const token = await signer.sign({ sub, session_id: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600 });
      return async (path: string, body?: object, key: string = crypto.randomUUID(), status = 200) => {
        const request = new Request("https://test.invalid/functions/v1/" + endpoint + "/v1/" + path, {
          method: body ? "POST" : "GET",
          headers: { authorization: "Bearer " + token, "content-type": "application/json", "idempotency-key": key },
          body: body && JSON.stringify(body),
        });
        const response = endpoint === "worker-telegram"
          ? await handleWorker(request, () => undefined, () => Promise.resolve(api))
          : await handleWithDeps(request, api);
        const data = await response.json();
        expect(response.status, path + " " + JSON.stringify(data.error ?? "")).toBe(status);
        return data;
      };
    }
    const resident = await client(authorId, "api");
    const manager = await client(admin.person.id, "api");
    const executor = await client(worker.person.id, "worker-telegram");
    const input = { kind: "request", text: "Протечка", source: "web", premises_id: premises };
    const request = await resident("requests", input, "resident-submit", 201);
    expect(request.number).toBeTruthy();
    expect(await resident("requests", input, "resident-submit", 201)).toEqual(request);
    const path = "requests/" + request.id;
    const review = await manager(path + "/transitions", { action: "start_review", expected_version: request.version });
    const work = await manager(path + "/start-work", {
      expected_version: review.version, assignee_person_id: worker.person.id, plan: "Заменить кран",
      due_at: new Date(Date.now() + 86400000).toISOString(),
    }, "assign-repair", 201);
    const taskPath = "tasks/" + work.task.id;
    const task = await executor(taskPath);
    expect(task).toMatchObject({ id: work.task.id, state: "awaiting_acceptance", can_execute: true });
    const accepted = await executor(taskPath + "/transitions", { action: "accept", version: task.version });
    const started = await executor(taskPath + "/transitions", { action: "start", version: accepted.version });
    const report = await executor(taskPath + "/reports", {
      version: started.version, performed_work: "Установлен новый кран", performed_at: new Date().toISOString(),
      result: "Протечка устранена", limitations: "", evidence: [],
    }, "worker-report", 201);
    expect(report.state).toBe("on_review");
    await manager(taskPath + "/transitions", { action: "approve", version: report.version, report_version: 1, result_checked: true });
    const current = await manager(path);
    const submitted = await manager(path + "/transitions", {
      action: "submit_result", expected_version: current.version, payload: { confirmation_payload: { summary: "Протечка устранена" } },
    });
    const deadline = Date.now() + 120_000;
    await dispatchNotices(deps, deadline);
    const sendTelegram = vi.fn(() => { throw new Error("Ожидалась доставка в симулятор"); });
    await sendNotifications(deps, sendTelegram, deadline);
    expect(sendTelegram).not.toHaveBeenCalled();
    expect(await db.query("select state,channel from notification where recipient_person_id=$1 and request_id=$2 and dedup_key=$3",
      [authorId, request.id, request.id + ":state:" + submitted.version + ":" + authorId]))
      .toEqual([{ state: "sent", channel: "simulator" }]);

    const card = await resident("resident/" + path);
    expect(card).toMatchObject({
      number: request.number, state: "awaiting_confirmation", confirmation: { version: submitted.confirmation_version,
        payload: { task_results: [expect.objectContaining({ result: "Протечка устранена" })] } },
    });
    const confirm = { action: "confirm_result", expected_version: card.version, payload: { confirmation_version: card.confirmation.version } };
    const closed = await resident(path + "/transitions", confirm, "author-confirm");
    expect(closed.state).toBe("closed");
    const stale = await resident(path + "/transitions", confirm, "author-confirm", 409);
    expect(stale.error.code).toBe("CONCURRENT_MODIFICATION");
    expect(await db.query("select actor_person_id from request_log where request_id=$1 and to_state='closed'", [request.id]))
      .toEqual([{ actor_person_id: authorId }]);
    expect(await resident("resident/" + path)).toMatchObject({ state: "closed", version: closed.version });
  }, 240_000);
});
