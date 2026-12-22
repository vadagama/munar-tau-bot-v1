// Smoke-тесты защиты jobs (LLD-01 §2, LLD-04 §1):
// секрет не настроен в среде — 500; неверный/отсутствующий заголовок x-jobs-secret — 401;
// верный заголовок — 200, обработано 0 задач (VS-0); GET .../health — 200; прочий GET — 404.

import { assertRejects, assertEquals } from "@std/assert";

import { handle, JOBS_SECRET_ENV, residentMenuSync, telegramSendMessage } from "./index.ts";

const envWithSecret = (name: string) =>
  name === JOBS_SECRET_ENV ? "stub-secret" : undefined;
const envEmpty = () => undefined;

function post(headers: Record<string, string>): Request {
  return new Request("https://example.functions/jobs", {
    method: "POST",
    headers,
  });
}

Deno.test("секрет не настроен в среде — 500 INTERNAL", async () => {
  const response = await handle(post({}), envEmpty);
  assertEquals(response.status, 500);
  const body = await response.json();
  assertEquals(body.error.code, "INTERNAL");
});

Deno.test("заголовок отсутствует — 401", async () => {
  const response = await handle(post({}), envWithSecret);
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "UNAUTHENTICATED");
});

Deno.test("неверный заголовок — 401", async () => {
  const response = await handle(
    post({ "x-jobs-secret": "wrong" }),
    envWithSecret,
  );
  assertEquals(response.status, 401);
});

Deno.test("верный заголовок — 200, пустая очередь", async () => {
  const response = await handle(
    post({ "x-jobs-secret": "stub-secret" }),
    envWithSecret,
    {
      db: {
        query: () => Promise.resolve([]),
        transaction: (fn) =>
          fn({
            query: <T>(sql: string) =>
              Promise.resolve(
                (sql.includes("pg_try_advisory_xact_lock")
                  ? [{ acquired: true }]
                  : []) as T[],
              ),
          }),
        close: () => Promise.resolve(),
      },
      audit: {
        append: () => Promise.reject(new Error("unused")),
        list: () => Promise.reject(new Error("unused")),
      },
    },
    () => Promise.resolve(),
  );
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.status, "ok");
  assertEquals(body.processed, 0);
});

Deno.test("ZAY: быстрый вызов проверяет сроки при пустой очереди и обрабатывает только уведомления заявок", async () => {
  const calls: string[] = [];
  const query = <T>(sql: string): Promise<T[]> => {
    calls.push(sql);
    return Promise.resolve((sql.includes("pg_try_advisory_xact_lock") ? [{ acquired: true }] : []) as T[]);
  };
  const response = await handle(new Request("https://example.functions/jobs?lane=access-applications", {
    method: "POST", headers: { "x-jobs-secret": "stub-secret" },
  }), envWithSecret, {
    db: { query, transaction: fn => fn({ query }), close: () => Promise.resolve() },
    audit: {
      append: () => Promise.reject(new Error("unused")),
      list: () => Promise.reject(new Error("unused")),
    },
  }, () => Promise.resolve());
  assertEquals(response.status, 200);
  assertEquals(calls.some(sql => sql.includes("reaction_due_at <= statement_timestamp()")), true);
  assertEquals(calls.some(sql => sql.includes("payload->>'type'='access_application'")), true);
  assertEquals(calls.some(sql => sql.includes("and event_type='access_application'")), true);
  assertEquals(calls.some(sql => sql.includes("from request_upload_job")), false);
});

Deno.test("GET /health — 200 без секрета", async () => {
  const response = await handle(
    new Request("https://example.functions/jobs/health"),
    envEmpty,
  );
  assertEquals(response.status, 200);
  assertEquals((await response.json()).service, "jobs");
});

Deno.test("GET без /health — 404 NOT_FOUND", async () => {
  const response = await handle(
    new Request("https://example.functions/jobs/queue"),
    envWithSecret,
  );
  assertEquals(response.status, 404);
  assertEquals((await response.json()).error.code, "NOT_FOUND");
});

Deno.test("занятый advisory lock завершает jobs без обработки очередей", async () => {
  let queries = 0;
  const response = await handle(
    post({ "x-jobs-secret": "stub-secret" }),
    envWithSecret,
    {
      db: {
        query: () => {
          throw new Error("Второй jobs не должен читать очередь");
        },
        transaction: (fn) =>
          fn({
            query: <T>() => {
              queries++;
              return Promise.resolve([{ acquired: false }] as T[]);
            },
          }),
        close: () => Promise.resolve(),
      },
      audit: {
        append: () => Promise.reject(new Error("unused")),
        list: () => Promise.reject(new Error("unused")),
      },
    },
  );
  assertEquals(response.status, 200);
  assertEquals((await response.json()).busy, true);
  assertEquals(queries, 1);
});

for (const [stage, queryFragment, fast, nextQuery] of [
  ["storage", null, false],
  ["polls", "select id from poll where state='open' and closes_at", false, "left join poll_reconciliation"],
  ["reports", "select public.capture_report_kpi()", false, "from report_export_job"],
  ["reportExports", "from report_export_job", false],
  ["financial", "select p.id from publication p where exists (", false, "from financial_obligation where completed_at is null"],
  ["schedules", "from job_schedule s join job_template", false, "from job_queue where kind='task.schedule'"],
  ["outbox", "select id,payload from outbox", false],
  ["digests", "where r.key='work_schedule'", false],
  ["gateReactions", "reaction_due_at <= statement_timestamp()", true],
  ["outbox", "select id,payload from outbox", true],
] as const) {
  Deno.test(`NTF-02: сбой ${stage} не мешает готовой доставке (${fast ? "заявки" : "общая очередь"})`, async () => {
    const calls: string[] = [];
    const sent: string[] = [];
    let queued = true;
    const query = <T>(sql: string): Promise<T[]> => {
      calls.push(sql);
      if (stage === "reportExports" && sql.includes("select public.capture_report_kpi()")) {
        return Promise.resolve([{ processed: 7 }] as T[]);
      }
      if (queryFragment && sql.includes(queryFragment)) return Promise.reject(new Error("private database error"));
      if (sql.includes("pg_try_advisory_xact_lock")) return Promise.resolve([{ acquired: true }] as T[]);
      if (queued && sql.startsWith("select * from notification where state='queued'")) {
        queued = false;
        return Promise.resolve([{
          id: "n1", attempts: 0, text: "Готово", telegram_user_id: "123", channel: "telegram",
          event_type: fast ? "access_application" : "personal",
        }] as T[]);
      }
      return Promise.resolve([]);
    };
    const response = await handle(new Request("https://example.functions/jobs" +
      (fast ? "?lane=access-applications" : ""), {
      method: "POST", headers: { "x-jobs-secret": "stub-secret" },
    }), name => {
      if (stage === "storage" && name === "FILE_STORAGE_BACKEND") return "r2";
      if (stage === "reports" || stage === "reportExports") {
        if (name === "SUPABASE_URL") return "https://storage.invalid";
        if (name === "SUPABASE_SERVICE_ROLE_KEY") return "stub";
      }
      return envWithSecret(name);
    }, {
      db: { query, transaction: fn => fn({ query }), close: () => Promise.resolve() },
      audit: { append: () => Promise.reject(new Error("unused")), list: () => Promise.reject(new Error("unused")) },
    }, (_chatId, text) => { sent.push(text); return Promise.resolve(); });

    if (queryFragment) assertEquals(calls.some(sql => sql.includes(queryFragment)), true);
    if (nextQuery) assertEquals(calls.some(sql => sql.includes(nextQuery)), true, nextQuery);
    if (stage === "storage") {
      assertEquals(calls.some(sql => sql.includes("event_ref->>'publicationAttachmentId' is null")), true);
    }
    assertEquals(calls.some(sql => sql.includes("select id,payload from outbox")), true);
    assertEquals(sent, ["Готово"]);
    assertEquals(calls.some(sql => sql.startsWith("update notification set state='sent'")), true);
    assertEquals(response.status, 500);
    const body = await response.json();
    assertEquals(body.error.code, "INTERNAL");
    assertEquals(body.error.details.failed_stages, [stage]);
    if (stage === "reportExports") assertEquals(body.error.details.processed, 7);
    assertEquals(body.error.details.sent, 1);
    assertEquals(JSON.stringify(body).includes("private database error"), false);
  });
}

Deno.test("NTF-02: при сбое самой доставки число отправок неизвестно", async () => {
  const query = <T>(sql: string): Promise<T[]> => {
    if (sql.includes("insert into notification_followup")) return Promise.reject(new Error("failed followup"));
    return Promise.resolve((sql.includes("pg_try_advisory_xact_lock") ? [{ acquired: true }] : []) as T[]);
  };
  const response = await handle(post({ "x-jobs-secret": "stub-secret" }), envWithSecret, {
    db: { query, transaction: fn => fn({ query }), close: () => Promise.resolve() },
    audit: { append: () => Promise.reject(new Error("unused")), list: () => Promise.reject(new Error("unused")) },
  });
  assertEquals(response.status, 500);
  const body = await response.json();
  assertEquals(body.error.details.failed_stages, ["delivery"]);
  assertEquals(body.error.details.sent, null);
});

function stubFetch(responses: { status: number; body: unknown }[]) {
  const calls: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (_input, init) => {
    urls.push(String(_input));
    calls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    const next = responses[Math.min(calls.length - 1, responses.length - 1)]!;
    return Promise.resolve(
      new Response(JSON.stringify(next.body), { status: next.status }),
    );
  };
  return {
    calls,
    urls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

Deno.test("sendMessage уходит с HTML-разметкой и без превью ссылок", async () => {
  const stub = stubFetch([{ status: 200, body: { ok: true } }]);
  try {
    await telegramSendMessage("token", "123", "<b>З-26-1</b> готово");
    assertEquals(stub.calls.length, 1);
    assertEquals(stub.calls[0]!.parse_mode, "HTML");
    assertEquals(stub.calls[0]!.link_preview_options, { is_disabled: true });
  } finally {
    stub.restore();
  }
});

Deno.test("подтверждение ответа правит исходное сообщение и при отказе отправляется отдельно", async () => {
  const stub = stubFetch([
    { status: 400, body: { ok: false, description: "Bad Request: message to edit not found" } },
    { status: 200, body: { ok: true } },
  ]);
  const markup = { inline_keyboard: [[{ text: "Изменить ответ", callback_data: "/poll id" }]] };
  try {
    await telegramSendMessage("token", "123", "Ваш ответ: Суббота", markup, 42);
    assertEquals(stub.urls.map(url => url.split("/").at(-1)), ["editMessageText", "sendMessage"]);
    assertEquals(stub.calls[0]!.message_id, 42);
    assertEquals(stub.calls[1]!.message_id, undefined);
    assertEquals(stub.calls[1]!.reply_markup, markup);
  } finally {
    stub.restore();
  }
});

Deno.test("повтор уже применённой правки подтверждения не создаёт сообщение", async () => {
  const stub = stubFetch([{ status: 400, body: { ok: false, description: "Bad Request: message is not modified" } }]);
  try {
    await telegramSendMessage("token", "123", "Ваш ответ: Суббота", { inline_keyboard: [] }, 42);
    assertEquals(stub.urls.map(url => url.split("/").at(-1)), ["editMessageText"]);
  } finally {
    stub.restore();
  }
});

Deno.test("отказ разбора разметки (400) — повтор без parse_mode", async () => {
  const stub = stubFetch([
    { status: 400, body: { ok: false, description: "Bad Request: can't parse entities" } },
    { status: 200, body: { ok: true } },
  ]);
  try {
    await telegramSendMessage("token", "123", "текст со случайным <b>");
    assertEquals(stub.calls.length, 2);
    assertEquals(stub.calls[0]!.parse_mode, "HTML");
    assertEquals(stub.calls[1]!.parse_mode, undefined);
    assertEquals(stub.calls[1]!.text, "текст со случайным <b>");
  } finally {
    stub.restore();
  }
});

Deno.test("клавиатура уходит с первой попыткой (срез UX B)", async () => {
  const stub = stubFetch([{ status: 200, body: { ok: true } }]);
  try {
    const markup = { inline_keyboard: [[{ text: "Далее", callback_data: "/requests page:2" }]] };
    await telegramSendMessage("token", "123", "готово", markup);
    assertEquals(stub.calls.length, 1);
    assertEquals(stub.calls[0]!.reply_markup, markup);
    assertEquals(stub.calls[0]!.parse_mode, "HTML");
  } finally {
    stub.restore();
  }
});

Deno.test("отказ 400 с клавиатурой — повтор без parse_mode, но с клавиатурой, затем совсем без неё", async () => {
  const stub = stubFetch([
    { status: 400, body: { ok: false, description: "Bad Request: can't parse entities" } },
    { status: 400, body: { ok: false, description: "Bad Request" } },
    { status: 200, body: { ok: true } },
  ]);
  try {
    const markup = { keyboard: [[{ text: "/tasks" }]], is_persistent: true };
    await telegramSendMessage("token", "123", "текст", markup);
    assertEquals(stub.calls.length, 3);
    assertEquals(stub.calls[0]!.parse_mode, "HTML");
    assertEquals(stub.calls[0]!.reply_markup, markup);
    assertEquals(stub.calls[1]!.parse_mode, undefined);
    assertEquals(stub.calls[1]!.reply_markup, markup);
    assertEquals(stub.calls[2]!.reply_markup, undefined);
    assertEquals(stub.calls[2]!.text, "текст");
  } finally {
    stub.restore();
  }
});

Deno.test("ошибка не-400 после fallback — выбрасывается для повторной попытки очереди", async () => {
  const stub = stubFetch([
    { status: 429, body: { ok: false, parameters: { retry_after: 3 } } },
  ]);
  try {
    await assertRejects(
      () => telegramSendMessage("token", "123", "текст"),
      Error,
      "TELEGRAM_429",
    );
  } finally {
    stub.restore();
  }
});

Deno.test("residentMenuSync: действующий профиль — chat-области без «Регистрации»", async () => {
  const stub = stubFetch([{ status: 200, body: { ok: true } }]);
  try {
    await residentMenuSync("token")("123", true);
    assertEquals(stub.calls.length, 3);
    for (const [index, lang] of [[0, undefined], [1, "ru"], [2, "kk"]] as const) {
      assertEquals(
        stub.urls[index]!.includes("setMyCommands"),
        true,
      );
      assertEquals(stub.calls[index]!.scope, { type: "chat", chat_id: 123 });
      assertEquals(stub.calls[index]!.language_code, lang);
      const commands = stub.calls[index]!.commands as { command: string }[];
      assertEquals(commands.length, 1);
      assertEquals(
        commands.some((command) => command.command === "register"),
        false,
      );
      assertEquals(commands[0]!.command, "start");
    }
  } finally {
    stub.restore();
  }
});

Deno.test("residentMenuSync: потеря профиля — chat-области сбрасываются", async () => {
  const stub = stubFetch([{ status: 200, body: { ok: true } }]);
  try {
    await residentMenuSync("token")("123", false);
    assertEquals(stub.calls.length, 3);
    for (const url of stub.urls) {
      assertEquals(url.includes("deleteMyCommands"), true);
    }
    assertEquals(stub.calls[0]!.scope, { type: "chat", chat_id: 123 });
    assertEquals(stub.calls[0]!.commands, undefined);
  } finally {
    stub.restore();
  }
});
