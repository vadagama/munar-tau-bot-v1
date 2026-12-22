import { expect, it, vi } from "vitest";
import type { DbClient } from "../../db/client.ts";
import { buildActor } from "../../pdp/actor.ts";
import { renderNotice } from "../../templates/notice.ts";
import { B1, makeTestActor } from "../../testing/actors.ts";
import {
  dispatchNotices,
  type Notice,
  noticeAllowed,
} from "../notifications/service.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { addMessage } from "./messages.ts";
import { transitionRequest } from "./service.ts";

function setup(notifyStaff = false) {
  const staff = makeTestActor("administrator", [B1]);
  const person = {
    id: "resident",
    fullName: "Житель",
    status: "active" as const,
    isTest: false,
  };
  const profile = {
    id: "profile",
    personId: person.id,
    language: "ru" as const,
    isTest: false,
  };
  const recipient = buildActor(person, profile, [], new Date());
  const request = {
    id: "request",
    number: "3-26-00028",
    description: "Не работает свет <в подъезде>",
    building_id: B1,
    author_person_id: recipient.person.id,
    state: "new",
    version: 1,
    is_test: false,
  };
  const notices: Notice[] = [];
  const deliveries: unknown[][] = [];
  let restricted = false;
  const db: DbClient = {
    close: async () => {},
    transaction: (fn) => fn(db),
    query: async <T>(sql: string, params: readonly unknown[] = []) => {
      if (sql.startsWith("select id,payload from outbox")) {
        return notices.map((payload) => ({ id: payload.key, payload })) as T[];
      }
      if (sql.startsWith("select p.id from profile")) {
        return [{ id: profile.id }] as T[];
      }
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
      if (sql.includes("from person where id =")) {
        return [{
          id: person.id,
          full_name: person.fullName,
          status: person.status,
          is_test: false,
        }] as T[];
      }
      if (sql.startsWith("select * from request")) return [request] as T[];
      if (sql.startsWith("select number from request")) {
        return [{ number: request.number }] as T[];
      }
      if (sql.startsWith("update request set state=$2,version=version+1")) {
        return [{ ...request, state: params[1], version: 2 }] as T[];
      }
      if (sql.startsWith("select distinct a.person_id from staff_assignment")) {
        return notifyStaff && params[3] !== staff.person.id
          ? [{ person_id: staff.person.id }] as T[]
          : [];
      }
      if (sql.includes("as participant")) {
        return [{ active_author: true }] as T[];
      }
      if (sql.startsWith("select max_per_message")) {
        return [{ max_per_message: 5 }] as T[];
      }
      if (sql.startsWith("select id from message")) {
        return (restricted ? [] : [{ id: params[0] }]) as T[];
      }
      if (sql.startsWith("update attachment set owner_type='message'")) {
        return [{ id: "file" }] as T[];
      }
      if (sql.includes("values ('notification.requested'")) {
        notices.push(JSON.parse(String(params[0])));
      }
      if (sql.startsWith("insert into notification(")) {
        deliveries.push([...params]);
      }
      return [];
    },
  };
  const deps = { db, audit: { append: vi.fn() } } as unknown as RegistryDeps;
  return {
    staff,
    recipient,
    request,
    notices,
    deliveries,
    deps,
    restrict: () => {
      restricted = true;
    },
  };
}

it("показывает жителю описание обращения и экранированный текст ответа", async () => {
  const { deps, staff, recipient, request, notices, deliveries, restrict } =
    setup();
  const result = await addMessage(deps, staff, request.id, {
    text: "  А что именно <у вас> случилось?  ",
  }, "reply");
  expect(notices).toHaveLength(1);
  const notice = notices[0]!;
  expect(notice).toMatchObject({
    personId: recipient.person.id,
    requestId: request.id,
    messageId: result.id,
  });
  expect(await dispatchNotices(deps)).toBe(1);
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0]?.[1]).toBe(
    "3-26-00028: Не работает свет &lt;в подъезде&gt;\nСообщение: А что именно &lt;у вас&gt; случилось?",
  );
  expect(JSON.parse(String(deliveries[0]?.[11]))).toEqual({
    inline_keyboard: [[{
      text: "Открыть обращение",
      callback_data: "/request 3-26-00028",
    }]],
  });
  const ref = JSON.parse(String(deliveries[0]?.[4]));
  expect(ref).toMatchObject({ messageId: result.id });
  restrict();
  expect(
    await noticeAllowed(deps.db, recipient, { ...ref, requestId: request.id }),
  ).toBe(false);
});

it("передаёт сотруднику текст сообщения жителя в worker-бот", async () => {
  const { deps, staff, recipient, request, notices, restrict } = setup(true);
  const result = await addMessage(deps, recipient, request.id, {
    text: "В первом подъезде",
  }, "resident-message");
  expect(notices).toHaveLength(1);
  const notice = notices[0]!;
  expect(notice).toMatchObject({
    personId: staff.person.id,
    bot: "worker",
    audience: "staff",
    messageId: result.id,
  });
  expect(renderNotice({ template: notice.template!, vars: notice.vars! }, "kk"))
    .toBe(
      "3-26-00028: Не работает свет &lt;в подъезде&gt;\nХабарлама: В первом подъезде",
    );
  expect(await noticeAllowed(deps.db, staff, notice)).toBe(true);
  restrict();
  expect(await noticeAllowed(deps.db, staff, notice)).toBe(false);
});

it("для сообщения без текста сообщает о вложении", async () => {
  const { deps, staff, request, notices } = setup();
  await addMessage(
    deps,
    staff,
    request.id,
    { attachments: ["file"] },
    "file-message",
  );
  const notice = notices[0]!;
  expect(renderNotice({ template: notice.template!, vars: notice.vars! }, "ru"))
    .toBe(
      "3-26-00028: Не работает свет &lt;в подъезде&gt;\nСообщение: Добавлены вложения",
    );
});

it.each([
  ["start_review", "Статус: На рассмотрении", undefined],
  [
    "ask_clarification",
    "Статус: Требуется уточнение информации\nСообщение: В каком подъезде?",
    "В каком подъезде?",
  ],
])(
  "отправляет описание и статус обоим ботам для перехода %s",
  async (action, expected, question) => {
    const { deps, staff, request, notices } = setup(true);
    await transitionRequest(deps, staff, request.id, {
      action,
      expected_version: request.version,
      reason: question,
      payload: { question },
    });
    expect(notices.map((n) => n.bot ?? "resident")).toEqual([
      "resident",
      "worker",
    ]);
    for (const notice of notices) {
      expect(
        renderNotice({ template: notice.template!, vars: notice.vars! }, "ru"),
      ).toBe(
        `3-26-00028: Не работает свет &lt;в подъезде&gt;\n${expected}`,
      );
      if (question) expect(notice.messageId).toEqual(expect.any(String));
    }
  },
);

it("не ставит внутреннее сообщение в очередь уведомлений", async () => {
  const { deps, staff, request, notices } = setup();
  await addMessage(deps, staff, request.id, {
    channel: "internal",
    text: "Служебная переписка",
  }, "internal");
  expect(notices).toEqual([]);
});
