import { expect, it } from "vitest";
import { sendNotifications } from "../domains/notifications/delivery.ts";
import { dispatchNotices } from "../domains/notifications/service.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import type { DbClient } from "../db/client.ts";
import { B1 } from "../testing/actors.ts";
import { pollId, t } from "../domains/polls/poll.test-support.ts";

it("приглашение в опрос содержит экранированный вопрос и кнопки ответов; при потере связи не доставляется", async () => {
  const sent: unknown[][] = [];
  let eligible = true;
  const db: DbClient = {
    close: async () => {},
    transaction: fn => fn(db),
    async query<T>(sql: string, params: readonly unknown[] = []) {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) rows = [{
        id: "one", payload: {
          personId: "p", key: "poll-invite", pollId, pollEvent: "opened", isTest: true,
          template: "notices.polls.opened", vars: { question: "<b>Когда?</b>", deadline: "01.11.2026 15:00" },
        },
      }];
      else if (sql.startsWith("select p.id from profile")) rows = [{ id: "profile" }];
      else if (sql.includes("from profile where id =")) rows = [{ id: "profile", person_id: "p", language: "ru", is_test: true, archived_at: null }];
      else if (sql.includes("from person where id =")) rows = [{ id: "p", status: "active", is_test: true }];
      else if (sql.startsWith("select p.*")) rows = [{
        id: pollId, state: "open", building_ids: [B1], is_test: true, closes_us: String(t + 60_000_000),
        options: [{ key: "yes", label: "Да" }, { key: "no", label: "Нет" }],
      }];
      else if (sql.startsWith("with clock")) rows = [{ at: new Date(t / 1000), us: String(t) }];
      else if (sql.includes("from audience_history_meta")) rows = [{ starts_at: String(t - 2000) }];
      else if (sql.includes("from audience_connection_event") && eligible) rows = [{
        id: "1", connection_id: "link", person_id: "p", building_id: B1, is_test: true,
        enabled: true, effective_at: String(t - 1000), valid_from: null, valid_until: null,
      }];
      else if (sql.startsWith("insert into notification(")) sent.push([...params]);
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  await dispatchNotices(deps);
  expect(sent[0]?.[1]).toBe("<b>&lt;b&gt;Когда?&lt;/b&gt;</b>\nИнформационный опрос\nОтветить до 01.11.2026 15:00 (Алматы)");
  expect(JSON.parse(String(sent[0]?.[11]))).toEqual({ inline_keyboard: [
    [{ text: "Да", callback_data: `/pv ${pollId} 0` }],
    [{ text: "Нет", callback_data: `/pv ${pollId} 1` }],
  ] });
  eligible = false;
  await dispatchNotices(deps);
  expect(sent).toHaveLength(1);
});
it("диспетчер материализует оба формата по языку и читает свежий store на каждый батч", async () => {
  const template = "errors.INTERNAL";
  let language = "kk", custom = "Жаңа", loads = 0;
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: (fn) => fn(db),
    query: async <T>(sql: string, p: readonly unknown[] = []) => {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) {
        rows = [{
          id: "one",
          payload: { personId: "p", key: "new", template, vars: {} },
        }, {
          id: "two",
          payload: {
            personId: "p",
            key: "old",
            text: { ru: "Старое", kk: "Ескі" },
          },
        }];
      } else if (sql.includes("from message_template t")) {
        loads++;
        rows = [{
          key: template,
          text_ru: "Новый",
          text_kk: custom,
          use_default: false,
        }];
      } else if (sql.startsWith("select p.id from profile")) {
        rows = [{
          id: "profile",
        }];
      } else if (sql.includes("from profile where id =")) {
        rows = [{
          id: "profile",
          person_id: "p",
          language,
          is_test: true,
          archived_at: null,
        }];
      } else if (sql.includes("from person where id =")) {
        rows = [{
          id: "p",
          full_name: "Тест",
          status: "active",
          is_test: true,
        }];
      } else if (sql.startsWith("insert into notification(")) sent.push([...p]);
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  expect(await dispatchNotices(deps)).toBe(2);
  expect(sent.map((p) => p[1])).toEqual(["Жаңа", "Ескі"]);
  custom = "Өзгертілді";
  await dispatchNotices(deps);
  expect(sent[2]?.[1]).toBe("Өзгертілді");
  language = "ru";
  await dispatchNotices(deps);
  expect(sent.slice(-2).map((p) => p[1])).toEqual(["Новый", "Старое"]);
  expect(loads).toBe(3);
});

/** Сводка загрузки мастера: кнопки одной строкой, callback_data — точные команды. */
it("сводка загрузки: «Сохранить запрос» → /sendrequest, «В главное меню» → /cancel", async () => {
  const template = "notices.bot_request-files_process_request_uploads_103";
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: (fn) => fn(db),
    query: async <T>(sql: string, p: readonly unknown[] = []) => {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) {
        rows = [{
          id: "one",
          payload: { personId: "p", key: "k", template, vars: {}, requestId: "r1" },
        }];
      } else if (sql.includes("from message_template t")) {
        rows = [];
      } else if (sql.startsWith("select p.id from profile")) {
        rows = [{ id: "profile" }];
      } else if (sql.includes("from profile where id =")) {
        rows = [{ id: "profile", person_id: "p", language: "ru", is_test: true, archived_at: null }];
      } else if (sql.includes("from person where id =")) {
        rows = [{ id: "p", full_name: "Тест", status: "active", is_test: true }];
      } else if (sql.startsWith("select number from request where id=$1")) {
        rows = [{ number: "З-26-00023" }];
      } else if (sql.startsWith("select * from request where id=$1")) {
        // noticeAllowed: автор читает свой черновик (PDP request.read).
        rows = [{
          id: "r1",
          author_person_id: "p",
          state: "draft",
          is_test: true,
          building_id: null,
          premises_id: null,
          complaint_route: null,
          complaint_subject_person_id: null,
          version: 1,
          number: "З-26-00023",
        }];
      } else if (sql.includes("as participant")) {
        rows = [{ participant: true, active_author: true }];
      } else if (sql.startsWith("insert into notification(")) sent.push([...p]);
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  expect(await dispatchNotices(deps)).toBe(1);
  expect(JSON.parse(String(sent[0]?.[11]))).toMatchObject({
    inline_keyboard: [[
      { text: "Сохранить запрос", callback_data: "/sendrequest" },
      { text: "В главное меню", callback_data: "/cancel" },
    ]],
  });
});

/** Отказ переноса файла: без request-разметки достаточно кнопки главного меню. */
it("отказ переноса файла: одна кнопка «В главное меню»", async () => {
  const template = "notices.bot_request-files_process_request_uploads_102";
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: (fn) => fn(db),
    query: async <T>(sql: string, p: readonly unknown[] = []) => {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) {
        rows = [{
          id: "one",
          payload: { personId: "p", key: "k", template, vars: {} },
        }];
      } else if (sql.includes("from message_template t")) {
        rows = [];
      } else if (sql.startsWith("select p.id from profile")) {
        rows = [{ id: "profile" }];
      } else if (sql.includes("from profile where id =")) {
        rows = [{ id: "profile", person_id: "p", language: "ru", is_test: true, archived_at: null }];
      } else if (sql.includes("from person where id =")) {
        rows = [{ id: "p", full_name: "Тест", status: "active", is_test: true }];
      } else if (sql.startsWith("insert into notification(")) sent.push([...p]);
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  await dispatchNotices(deps);
  expect(JSON.parse(String(sent[0]?.[11]))).toMatchObject({
    inline_keyboard: [[
      { text: "В главное меню", callback_data: "/cancel" },
    ]],
  });
});

it.each([
  ["ru", "https://osi-resident.pages.dev", "По заявке ЗА-26-00042 готов результат", {
    text: "Открыть в приложении",
    web_app: { url: "https://osi-resident.pages.dev/?open=application_" + B1 },
  }],
  ["kk", "https://t.me/munar_tau_user_bot", "ЗА-26-00042 өтінімі бойынша нәтиже дайын", {
    text: "Қолданбада ашу",
    url: "https://t.me/munar_tau_user_bot?startapp=application_" + B1,
  }],
])("результат заявки из outbox доставляется на %s с одной кнопкой Mini App", async (language, launchUrl, title, button) => {
  let queued: Record<string, unknown> | undefined;
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: fn => fn(db),
    async query<T>(sql: string, params: readonly unknown[] = []) {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) rows = [{
        id: "event", payload: {
          personId: "p", key: "result", type: "access_application", audience: "resident",
          accessApplicationId: B1, template: "notices.access_application.result",
          vars: { number: "ЗА-26-00042" },
        },
      }];
      else if (sql.startsWith("select p.id from profile")) rows = [{ id: "profile" }];
      else if (sql.includes("from profile where id =")) rows = [{ id: "profile", person_id: "p", language, is_test: false, archived_at: null }];
      else if (sql.includes("from person where id =")) rows = [{ id: "p", status: "active", is_test: false }];
      else if (sql.includes("from access_application where id =")) rows = [{ author_person_id: "p" }];
      else if (sql.startsWith("select state from access_application")) rows = [{ state: "awaiting_confirmation" }];
      else if (sql.startsWith("select telegram_user_id from profile")) rows = [{ telegram_user_id: "12345" }];
      else if (sql.startsWith("insert into notification(")) queued = {
        created_at: "2026-12-19T17:39:00Z", id: "notice", channel: "telegram", recipient_person_id: "p", bot: "resident",
        text: params[1], event_type: params[3], event_ref: params[4], audience: params[8],
        reply_markup: JSON.parse(String(params[11])),
      };
      else if (sql.startsWith("select * from notification where state='queued'") && queued) {
        rows = [queued];
        queued = undefined;
      }
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  expect(await dispatchNotices(deps)).toBe(1);
  expect(queued).toBeDefined();
  expect(await sendNotifications(deps, async (...args) => { sent.push(args); },
    undefined, undefined, undefined, false, launchUrl)).toBe(1);
  expect(sent[0]?.[1]).toContain(language === "ru"
    ? "\n\nДата события: 19.12.2026 22:39\nТекущий статус: Ожидает подтверждения"
    : "\n\nОқиға уақыты: 19.12.2026 22:39\nАғымдағы күйі: Растауды күтуде");
  expect(sent).toEqual([["12345", expect.stringContaining(title), "resident", {
    inline_keyboard: [[button]],
  }]]);
});

it("публикация из прежней очереди получает дату выпуска и ссылку на карточку", async () => {
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: fn => fn(db),
    async query<T>(sql: string, params: readonly unknown[] = []) {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) rows = [{
        id: "legacy", payload: {
          personId: "p", key: "legacy", publicationId: B1, type: "publication", audience: "publication",
          template: "notices.publications_service_broadcast_publication_1",
          vars: { row_title: "Собрание", row_body: "Начало в 19:00" },
        },
      }];
      else if (sql.startsWith("select p.id from profile")) rows = [{ id: "profile" }];
      else if (sql.includes("from profile where id =")) rows = [{ id: "profile", person_id: "p", language: "ru", is_test: true, archived_at: null }];
      else if (sql.includes("from person where id =")) rows = [{ id: "p", status: "active", is_test: true }];
      else if (sql.startsWith("select id,kind,state from publication")) rows = [{ id: B1, kind: "announcement", state: "published" }];
      else if (sql.startsWith("select exists(select 1 from connection")) rows = [{ ok: true }];
      else if (sql.startsWith("select published_at from publication")) rows = [{ published_at: "2026-12-18T20:00:00Z" }];
      else if (sql.startsWith("insert into notification(")) sent.push([...params]);
      return rows as T[];
    },
  };
  await dispatchNotices({ db } as RegistryDeps);
  expect(sent).toHaveLength(1);
  expect(sent[0]![1]).toBe("Собрание\nНачало в 19:00\n\nДата публикации: 19.12.2026 01:00");
  expect(JSON.parse(String(sent[0]![11]))).toEqual({
    inline_keyboard: [[{ text: "Открыть в приложении", web_app: { url: "https://osi-resident.pages.dev/?open=publication_" + B1 } }]],
  });
});

it.each([
  { language: "ru", botName: "munar_tau_user_bot", expected: {
    text: "Открыть в приложении", url: "https://t.me/munar_tau_user_bot?startapp=add-premises",
  } },
  { language: "kk", launchUrl: "https://osi-resident.pages.dev", expected: {
    text: "Қолданбада ашу", web_app: { url: "https://osi-resident.pages.dev/?open=add-premises" },
  } },
  { language: "ru", expected: { text: "Добавить помещение", callback_data: "/add" } },
])("уведомление о подтверждении доступа содержит кнопку добавления помещения", async ({ language, launchUrl, botName, expected }) => {
  let queued: Record<string, unknown> | undefined;
  const sent: unknown[][] = [];
  const db: DbClient = {
    close: async () => {},
    transaction: fn => fn(db),
    async query<T>(sql: string, params: readonly unknown[] = []) {
      let rows: unknown[] = [];
      if (sql.startsWith("select id,payload from outbox")) rows = [{
        id: "event", payload: {
          personId: "p", key: "registration-approval", audience: "personal",
          template: "notices.registration.access_approved", miniAppAddPremises: true,
        },
      }];
      else if (sql.startsWith("select p.id from profile")) rows = [{ id: "profile" }];
      else if (sql.includes("from profile where id =")) rows = [{ id: "profile", person_id: "p", language, is_test: false, archived_at: null }];
      else if (sql.includes("from person where id =")) rows = [{ id: "p", status: "active", is_test: false }];
      else if (sql.startsWith("select telegram_user_id from profile")) rows = [{ telegram_user_id: "12345" }];
      else if (sql.startsWith("insert into notification(")) queued = {
        id: "notice", channel: "telegram", recipient_person_id: "p", bot: "resident",
        text: params[1], event_type: params[3], event_ref: params[4], audience: params[8],
        reply_markup: JSON.parse(String(params[11])),
      };
      else if (sql.startsWith("select * from notification where state='queued'") && queued) {
        rows = [queued];
        queued = undefined;
      }
      return rows as T[];
    },
  };
  const deps = { db } as RegistryDeps;
  expect(await dispatchNotices(deps)).toBe(1);
  expect(await sendNotifications(deps, async (...args) => { sent.push(args); },
    undefined, undefined, undefined, false, launchUrl, undefined, botName)).toBe(1);
  expect(sent).toEqual([["12345", expect.stringContaining(
    language === "ru" ? "квартиру или другое имущество" : "пәтеріңізді немесе басқа мүлікті",
  ), "resident", { inline_keyboard: [[expected]] }]]);
});
