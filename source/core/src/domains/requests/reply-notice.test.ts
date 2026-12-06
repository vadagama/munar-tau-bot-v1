import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { buildActor } from "../../pdp/actor.ts";
import { B1, makeTestActor } from "../../testing/actors.ts";
import { dispatchNotices, noticeAllowed, type Notice } from "../notifications/service.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { addMessage } from "./messages.ts";

function setup() {
  const staff = makeTestActor("administrator", [B1]);
  const person = { id: "resident", fullName: "Житель", status: "active" as const, isTest: false };
  const profile = { id: "profile", personId: person.id, language: "ru" as const, isTest: false };
  const recipient = buildActor(person, profile, [], new Date());
  const request = {
    id: "request",
    number: "3-26-00028",
    building_id: B1,
    author_person_id: recipient.person.id,
    state: "new",
    is_test: false,
  };
  const notices: Notice[] = [];
  const deliveries: unknown[][] = [];
  let restricted = false;
  const db: DbClient = {
    close: async () => {},
    transaction: (fn) => fn(db),
    query: async <T>(sql: string, params: readonly unknown[] = []) => {
      if (sql.startsWith("select id,payload from outbox")) return notices.map((payload) => ({ id: payload.key, payload })) as T[];
      if (sql.startsWith("select p.id from profile")) return [{ id: profile.id }] as T[];
      if (sql.includes("from profile where id =")) {
        return [{
          id: profile.id,
          person_id: person.id,
          telegram_user_id: "12345",
          language: profile.language,
          is_test: false,
          archived_at: null,
        }] as T[];
      }
      if (sql.includes("from person where id =")) return [{ id: person.id, full_name: person.fullName, status: person.status, is_test: false }] as T[];
      if (sql.startsWith("select * from request")) return [request] as T[];
      if (sql.startsWith("select number from request")) return [{ number: request.number }] as T[];
      if (sql.includes("as participant")) return [{ active_author: true }] as T[];
      if (sql.startsWith("select max_per_message")) return [{ max_per_message: 5 }] as T[];
      if (sql.startsWith("insert into message")) return [{ created_at: "2026-12-06T18:08:00Z" }] as T[];
      if (sql.startsWith("select id from message")) return (restricted ? [] : [{ id: params[0] }]) as T[];
      if (sql.startsWith("insert into outbox")) notices.push(JSON.parse(String(params[0])));
      if (sql.startsWith("insert into notification(")) deliveries.push([...params]);
      return [];
    },
  };
  const deps = { db, audit: { append: vi.fn() } } as unknown as RegistryDeps;
  return { staff, recipient, request, notices, deliveries, deps, restrict: () => { restricted = true; } };
}

it("показывает жителю время сохранённого ответа и экранированный текст", async () => {
  const { deps, staff, recipient, request, notices, deliveries, restrict } = setup();
  const result = await addMessage(deps, staff, request.id, { text: "  А что именно <у вас> случилось?  " }, "reply");
  expect(notices).toHaveLength(1);
  const notice = notices[0]!;
  expect(notice).toMatchObject({ personId: recipient.person.id, requestId: request.id, messageId: result.id });
  expect(await dispatchNotices(deps)).toBe(1);
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0]?.[1]).toBe(
    'Ответ по вашему обращению 3-26-00028\n"06.12.2026 23:08 - А что именно &lt;у вас&gt; случилось?"',
  );
  expect(JSON.parse(String(deliveries[0]?.[11]))).toEqual({
    inline_keyboard: [[{ text: "Открыть обращение", callback_data: "/request 3-26-00028" }]],
  });
  const ref = JSON.parse(String(deliveries[0]?.[4]));
  expect(ref).toMatchObject({ messageId: result.id });
  restrict();
  expect(await noticeAllowed(deps.db, recipient, { ...ref, requestId: request.id })).toBe(false);
});

it("не ставит внутреннее сообщение в очередь уведомлений", async () => {
  const { deps, staff, request, notices } = setup();
  await addMessage(deps, staff, request.id, { channel: "internal", text: "Служебная переписка" }, "internal");
  expect(notices).toEqual([]);
});
