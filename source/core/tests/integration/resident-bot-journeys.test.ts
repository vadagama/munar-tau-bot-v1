import { expect, it } from "vitest";
import { processInbound } from "../../src/bot/inbound.ts";
import { actorForTelegram } from "../../src/bot/registration.ts";
import type { DbClient } from "../../src/db/client.ts";
import { SqlAuditRepo } from "../../src/domains/audit/repo.ts";
import { answerPoll } from "../../src/domains/polls/service.ts";
import { SEED } from "./helpers.ts";
import { describeWithDb } from "./with-db.ts";

interface Reply {
  text: string;
  channel: string;
  reply_markup: { inline_keyboard: { text: string; callback_data?: string }[][] } | null;
}

function chat(db: DbClient, telegramId: number = SEED.testExecutorTelegramId) {
  const deps = { db, audit: new SqlAuditRepo() };
  let nextId = 1;
  let last: Reply | undefined;
  let repeat: (() => Promise<boolean>) | undefined;

  async function send(value: string, callback = false) {
    const id = nextId++;
    const from = { id: telegramId };
    const message = { message_id: id, chat: { id: telegramId, type: "private" } };
    const update = callback
      ? { update_id: id, callback_query: { id: String(id), from, message, data: value } }
      : { update_id: id, message: { ...message, from, text: value } };
    repeat = () => processInbound(deps, update, "resident");
    await expect(repeat()).resolves.toBe(true);
    const replies = await db.query<Reply>(
      "select text,channel,reply_markup from notification where bot='resident' and dedup_key=$1",
      [`telegram:resident:${id}:reply`],
    );
    expect(replies).toHaveLength(1);
    last = replies[0]!;
    return last;
  }

  async function press(value: string | RegExp) {
    const control = last?.reply_markup?.inline_keyboard.flat().find(button => button.callback_data &&
      (typeof value === "string" ? button.callback_data === value || button.text === value : value.test(button.callback_data)));
    expect(control?.callback_data, `Кнопка ${String(value)} в ответе ${last?.text}`).toBeDefined();
    return send(control!.callback_data!, true);
  }

  return { send, press, replay: () => repeat!() };
}

describeWithDb("Сценарии жителя через Telegram update и outbox", getDb => {
  it("REG-01: житель подаёт анкету без помещения, а повтор согласия не создаёт вторую", async () => {
    const db = getDb();
    const telegramId = -103;
    const resident = chat(db, telegramId);
    await resident.send("/start");
    await resident.press("/register");
    await resident.send("ru");
    await resident.send("Тестовый житель");
    await resident.send("+77010000037");
    expect(await db.query("select id from registration where telegram_user_id=$1", [telegramId])).toHaveLength(0);

    expect((await resident.send("да")).text).toContain("Анкета принята");
    await expect(resident.replay()).resolves.toBe(false);
    const rows = await db.query(
      "select state,premises_id,role,draft from registration where telegram_user_id=$1",
      [telegramId],
    );
    expect(rows).toEqual([expect.objectContaining({
      state: "pending_review", premises_id: null, role: null,
      draft: expect.objectContaining({ full_name: "Тестовый житель", language: "ru" }),
    })]);
    expect((await resident.press("/status")).text).toContain("Ожидает проверки");
  });

  it("REQ-03/05: четыре вида обращения проходят от черновика до номера и карточки", async () => {
    const db = getDb();
    const resident = chat(db);
    const kinds = ["request", "question", "complaint", "emergency"];
    for (const [index, kind] of kinds.entries()) {
      const description = `Сценарий подачи ${kind}`;
      await resident.send("/newrequest");
      await resident.press(String(index + 1));
      await resident.send("Дом 1, подъезд 2");
      await resident.send(description);
      await resident.press("/sendrequest");
      expect(await db.query("select id from request where description=$1 and state='draft'", [description])).toHaveLength(1);
      const sent = await resident.press("/sendrequest");
      await expect(resident.replay()).resolves.toBe(false);
      const rows = await db.query<{ id: string; kind: string; number: string; state: string; location_text: string; urgency: string }>(
        "select id,kind,number,state,location_text,urgency from request where description=$1",
        [description],
      );
      expect(rows).toEqual([expect.objectContaining({
        kind, state: "new", number: expect.any(String), location_text: "Дом 1, подъезд 2",
        ...(kind === "emergency" ? { urgency: "high" } : {}),
      })]);
      expect(sent.text).toContain(rows[0]!.number);
      expect(sent.channel).toBe("simulator");
      expect((await resident.send(`/start req_${rows[0]!.id}`)).text).toContain(description);
    }
  });

  it("NTF: изменение настроек через кнопки сохраняет режим и язык для следующего входа", async () => {
    const db = getDb();
    const resident = chat(db);
    await resident.send("/notifications");
    await resident.press("/notifications publication");
    await resident.press("/notifications publication digest");
    await resident.press("/notifications language kk");
    const settings = await resident.send("/notifications");
    expect(settings.text).toContain("Жаңалықтар: шолу");
    expect(settings.channel).toBe("simulator");
    expect(await db.query("select language from profile where telegram_user_id=$1", [SEED.testExecutorTelegramId]))
      .toEqual([{ language: "kk" }]);
  });

  it("ZAY: черновик проезда из чата получает один номер и двух назначенных дежурных", async () => {
    const db = getDb();
    const [premises] = await db.query<{ id: string }>(
      "insert into premises(building_id,kind,number,is_test) values($1,'apartment','501',true) returning id",
      [SEED.building1],
    );
    await db.query(
      "insert into connection(person_id,premises_id,role,basis,status) values($1,$2,'resident','family','active')",
      [SEED.testExecutorPersonId, premises!.id],
    );
    const [barrier] = await db.query<{ id: string }>(
      "insert into access_barrier(name,active) values ('Тестовый въезд',true) returning id",
    );
    await db.query(
      `with assignment as (insert into staff_assignment(person_id,role) values ($1,'duty') returning id)
       insert into staff_scope(assignment_id,building_id) select id,$2 from assignment`,
      [SEED.testAdminPersonId, SEED.building1],
    );
    await db.query(
      "insert into access_application_assignment(kind,is_test,person_id,reserve_person_id) values ('gate_opening',true,$1,$2)",
      [SEED.chairmanPersonId, SEED.testAdminPersonId],
    );
    await db.query(
      `insert into time_rule_version(rule_id,version,params,reason)
       select id,1,'{"hours":0.5,"clock":"calendar","advance_minutes":0}'::jsonb,'ZAY fixture'
       from time_rule where key='gate_response' on conflict (rule_id,version) do nothing`,
    );

    const resident = chat(db);
    await resident.send("/applications");
    await resident.press("/newapplication");
    await resident.press("/ga start");
    await resident.press(new RegExp(` pick ${premises!.id}$`));
    await resident.press(new RegExp(` pick ${barrier!.id}$`));
    await resident.send("123ABC02");
    await resident.press(/ now$/);
    await resident.press(/ skip$/);
    const sent = await resident.press(/^\/gasend /);
    await expect(resident.replay()).resolves.toBe(false);
    const rows = await db.query<{ id: string; number: string }>(
      "select id,number,state,assigned_person_id,reserve_person_id from access_application where author_person_id=$1",
      [SEED.testExecutorPersonId],
    );
    expect(rows).toEqual([expect.objectContaining({
      number: expect.any(String), state: "new", assigned_person_id: SEED.chairmanPersonId,
      reserve_person_id: SEED.testAdminPersonId,
    })]);
    expect(sent.text).toContain(rows[0]!.number);
    expect(sent.channel).toBe("simulator");
    await resident.send("/applications");
    expect((await resident.press(`/gateapplication ${rows[0]!.id}`)).text).toContain("123ABC02");
  });

  it("POL: после голоса в чате изменение через домен опросов отражается в карточке бота", async () => {
    const db = getDb();
    const deps = { db, audit: new SqlAuditRepo() };
    const [premises] = await db.query<{ id: string }>(
      "insert into premises(building_id,kind,number,is_test) values($1,'apartment','501',true) returning id",
      [SEED.building1],
    );
    await db.query(
      "insert into connection(person_id,premises_id,role,basis,status) values($1,$2,'resident','family','active')",
      [SEED.testExecutorPersonId, premises!.id],
    );
    const [poll] = await db.query<{ id: string }>(
      `insert into poll(question,options,building_ids,closes_at,is_test,created_by)
       values('День встречи','[{"key":"sat","label":"Суббота"},{"key":"sun","label":"Воскресенье"}]',
         array[$1::uuid],clock_timestamp()+interval '1 hour',true,$2) returning id`,
      [SEED.building1, SEED.testAdminPersonId],
    );
    await db.query("update poll set state='open',opened_at=clock_timestamp(),version=version+1 where id=$1", [poll!.id]);
    const resident = chat(db);
    await resident.send(`/start poll_${poll!.id}`);
    expect((await resident.press("Суббота")).text).toContain("Ваш ответ: Суббота");
    const actor = await actorForTelegram(deps, String(SEED.testExecutorTelegramId));
    expect(actor).not.toBeNull();
    await answerPoll(deps, actor!, poll!.id, { option_key: "sun", expected_version: 1 }, "resident-poll-change");
    expect((await resident.press(`/poll ${poll!.id}`)).text).toContain("Воскресенье");
    expect(await db.query("select option_key,version from poll_answer where poll_id=$1", [poll!.id]))
      .toEqual([{ option_key: "sun", version: 2 }]);
  });
});
