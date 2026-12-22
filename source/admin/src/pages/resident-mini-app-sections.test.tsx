import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { failure, launchResident, recordId, recordTime } from "../test/resident-mini-app";

const button = (name: string) => screen.getByRole("button", { name });
const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const pollPath = `/v1/polls/${recordId}`;
const poll = {
  id: recordId, question: "День встречи", closes_at: recordTime, state: "open",
  deadline_passed: false, can_answer: true, can_results: false, cancel_reason: null, buildings: [],
  options: [{ key: "sat", label: "Суббота" }, { key: "sun", label: "Воскресенье" }],
};

it("житель находит опрос, голосует, меняет ответ и видит итог после закрытия", async () => {
  let own: { option_key: string; included: boolean; version: number } | null = null;
  const { calls } = await launchResident(call => {
    if (call.path === "/v1/polls") return {
      items: call.url.searchParams.has("offset") ? [poll] : [{ ...poll, id: "earlier", question: "Другой опрос" }],
      has_more: !call.url.searchParams.has("offset"),
    };
    if (call.path === pollPath) {
      const closed = own?.version === 2;
      return { ...poll, own_answer: own, state: closed ? "closed" : "open", can_answer: !closed, can_results: closed };
    }
    if (call.path === pollPath + "/answer") {
      own = call.method === "POST" ? { option_key: "sat", included: true, version: 1 }
        : { option_key: "sun", included: true, version: 2 };
      return own;
    }
    if (call.path === pollPath + "/results") return {
      participants_count: 4, distribution: [{ option_key: "sun", count: 4 }],
    };
  });
  await click("Опросы");
  await click("Показать ещё");
  await click(poll.question);
  await click("Суббота");
  await screen.findByText("Ответ сохранён.");
  expect(button("Суббота")).toBeDisabled();
  fireEvent.click(button("Воскресенье"));
  expect(await screen.findByText(/Выбранный вариант/)).toBeInTheDocument();
  expect(calls.filter(call => call.path.endsWith("/answer"))).toHaveLength(1);
  await click("Подтвердить ответ");
  expect(await screen.findByRole("heading", { name: "Сводные итоги" })).toBeInTheDocument();
  expect(screen.getByText("Воскресенье · 4")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Суббота" })).not.toBeInTheDocument();
  const writes = calls.filter(call => call.path.endsWith("/answer"));
  expect(writes.map(call => [call.method, call.body])).toEqual([
    ["POST", { option_key: "sat", expected_version: 0 }],
    ["PATCH", { option_key: "sun", expected_version: 1 }],
  ]);
  expect(new Set(writes.map(call => call.headers.get("idempotency-key"))).size).toBe(2);
  expect(calls.find(call => call.url.searchParams.has("offset"))?.url.searchParams.get("offset")).toBe("1");
});

it("Mini App обновляет опрос, если ранее открытый вариант уже нельзя сохранить", async () => {
  let closed = false;
  const { calls } = await launchResident(call => {
    if (call.path === pollPath) return {
      ...poll, state: closed ? "canceled" : "open", can_answer: !closed,
      cancel_reason: closed ? "Встреча перенесена." : null,
      own_answer: { option_key: "sat", included: true, version: 1 },
    };
    if (call.path === pollPath + "/answer") {
      closed = true;
      return failure(409, "CONCURRENT_MODIFICATION");
    }
  }, { start: `poll_${recordId}` });
  await click("Воскресенье");
  await click("Подтвердить ответ");
  expect(await screen.findByText("Опрос отменён. Встреча перенесена.")).toBeInTheDocument();
  expect(screen.getByText("Показано актуальное состояние опроса.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Воскресенье" })).not.toBeInTheDocument();
  expect(calls.filter(call => call.path.endsWith("/results"))).toHaveLength(0);
});

it.each(["incident", "outage"] as const)("житель читает карточку %s и догружает историю опубликованных обновлений", async kind => {
  const outage = { id: recordId, title: "Плановые работы", state: "published", kind: "outage", body: "Замена задвижки",
    planned_start: recordTime, planned_end: "2026-12-19T07:00:00Z", restored_at: null };
  const incident = { id: recordId, title: "Авария водопровода", state: "active", public_text: "Бригада на месте",
    forecast: "Через два часа", scope: [{ building_id: "b1", zone: "Подъезд 1", recovered_at: recordTime }] };
  const detail = kind === "incident" ? incident : outage;
  const path = `/v1/${kind === "incident" ? "incidents" : "publications"}/${recordId}`;
  const { calls } = await launchResident(call => {
    if (call.path === "/v1/incidents") return { items: [incident, { ...incident, id: "internal", title: "Служебная авария", public_text: null }] };
    if (call.path === "/v1/publications") return { items: [outage, { ...outage, id: "draft", title: "Черновик отключения", state: "draft" }] };
    if (call.path === path) return detail;
    if (call.path === path + "/updates") {
      const older = call.url.searchParams.has("cursor");
      return {
        items: [{ id: older ? "1" : "2", kind: older ? "notice" : "partial_recovery",
          published_at: recordTime, summary: older ? "Первая публикация" : "Свежая сводка" }],
        next_cursor: older ? null : "older",
      };
    }
  });
  await click("Оповещения");
  await click(detail.title);
  expect(await screen.findByRole("heading", { name: detail.title })).toBeInTheDocument();
  expect(await screen.findByText("Свежая сводка")).toBeInTheDocument();
  await click("Более ранние обновления");
  expect(await screen.findByText("Первая публикация")).toBeInTheDocument();
  expect(screen.getByText("Свежая сводка")).toBeInTheDocument();
  expect(calls.find(call => call.url.searchParams.has("cursor"))?.url.searchParams.get("cursor")).toBe("older");
  await click("К списку оповещений");
  expect(await screen.findByRole("button", { name: detail.title })).toBeInTheDocument();
  expect(screen.queryByText("Служебная авария")).not.toBeInTheDocument();
  expect(screen.queryByText("Черновик отключения")).not.toBeInTheDocument();
});

const applications = "/v1/resident/access-applications";
const applicationPath = `${applications}/${recordId}`;
const application = { id: recordId, number: null, version: 1, state: "draft", files: [], messages: [], actions: [] };
const kinds = ["gate_opening", "permanent_vehicle", "parking_access", "entrance_pass"];

it.each([
  ["gate_opening", "Помещение", { barrier_id: "barrier", arrival_mode: "scheduled", expected_arrival_at: "2026-12-21T10:15:00+05:00", track_url: "" }],
  ["permanent_vehicle", "Помещение", { recipient_person_id: "relative" }],
  ["parking_access", "Парковочное место", {}],
  ["entrance_pass", "Помещение", { recipient_person_id: "relative", entrance: "2" }],
] as const)("житель создаёт черновик заявки %s и подаёт его после подготовки", async (kind, placeLabel, fields) => {
  let submitted = false;
  let uploaded = false;
  let attempts = 0;
  const picture = new File(["test jpeg"], "photo.jpg", { type: "image/jpeg" });
  const { calls } = await launchResident(call => {
    if (call.path === applications) return { items: [], has_more: false };
    if (call.path === applications + "/context") return {
      kinds, self_id: "self", premises: [{ id: "place", label: "Помещение 12" }],
      barriers: [{ id: "barrier", name: "Въезд" }],
      recipients: [{ id: "self", full_name: "Тестовый житель" }, { id: "relative", full_name: "Тестовый получатель" }],
    };
    if (call.path === applications + "/drafts") return { id: recordId };
    if (call.path === applicationPath) return {
      ...application, kind, ...(submitted && { state: "new", version: 2, number: "ТЗА-1" }),
      files: uploaded ? [{ id: "photo", filename: picture.name, status: "complete" }] : [],
    };
    if (call.path === "/v1/files/upload-url") return { attachment_id: "photo" };
    if (call.path === "/v1/files/photo/upload") {
      if (++attempts === 1) return failure(503, "INTERNAL", "Фото не загрузилось");
      return {};
    }
    if (call.path === "/v1/files/photo/retry") return {};
    if (call.path === "/v1/files/photo/complete") { uploaded = true; return {}; }
    if (call.path === "/v1/files/photo/url") return { url: "https://files.test/photo.jpg" };
    if (call.path === applicationPath + "/submit") { submitted = true; return {}; }
  });
  await click("Заявки");
  await click("Новая заявка");
  await waitFor(() => expect(screen.getByLabelText("Вид заявки")).toHaveValue("gate_opening"));
  await screen.findByRole("option", { name: "Пропуск в подъезд" });
  change("Вид заявки", kind);
  await screen.findByRole("option", { name: "Помещение 12" });
  change(placeLabel, "place");
  await screen.findByRole("option", { name: "Помещение 12" });
  if (kind === "gate_opening") {
    change("Шлагбаум", "barrier");
    change("Когда нужен проезд", "later");
    change("Дата и время приезда по Алматы", "2026-12-21T10:15");
  }
  if (kind === "permanent_vehicle" || kind === "entrance_pass") change("Получатель", "relative");
  if (kind === "entrance_pass") change("Подъезд", "2");
  else change("Госномер", "123ABC02");
  fireEvent.click(button("Сохранить черновик"));
  const submit = await screen.findByRole("button", { name: "Отправить заявку" });
  if (kind === "entrance_pass") {
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Фотография получателя"), { target: { files: [picture] } });
    await click("Загрузить изображение");
    expect(await screen.findByText("Фото не загрузилось")).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await click("Загрузить изображение");
    await click("photo.jpg");
    expect(await screen.findByRole("link", { name: "Открыть вложение" })).toHaveAttribute("href", "https://files.test/photo.jpg");
    expect(calls.filter(call => call.path.startsWith("/v1/files")).map(call => call.path)).toEqual([
      "/v1/files/upload-url", "/v1/files/photo/upload", "/v1/files/photo/retry",
      "/v1/files/photo/upload", "/v1/files/photo/complete", "/v1/files/photo/url",
    ]);
    expect(calls.find(call => call.path.endsWith("/upload"))?.body).toBe(picture);
  }
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(await screen.findByRole("heading", { name: "ТЗА-1" })).toBeInTheDocument();
  const draft = calls.find(call => call.path.endsWith("/drafts"));
  expect(draft?.body).toEqual({
    kind, premises_id: "place", ...(kind === "entrance_pass" ? {} : { plate_number: "123ABC02" }), ...fields,
  });
  expect(draft?.headers.get("idempotency-key")).toBeTruthy();
  const send = calls.find(call => call.path.endsWith("/submit"));
  expect(send?.body).toEqual({ expected_version: 1 });
  expect(send?.headers.get("idempotency-key")).toBeTruthy();
});

it("житель исправляет черновик по настроенному виду с обязательным комментарием", async () => {
  let comment = "Буду у второго въезда";
  let version = 4;
  const { calls } = await launchResident(call => {
    if (call.path === applications + "/context") return {
      kinds: ["gate_opening"], self_id: "self",
      variants: [{ id: "variant", name: "Гостевой проезд", kind: "gate_opening", comment_mode: "required", track_mode: "hidden" }],
      premises: [{ id: "place", label: "Помещение 12" }], barriers: [{ id: "barrier", name: "Въезд" }], recipients: [],
    };
    if (call.path === applicationPath && call.method === "PATCH") {
      const fields = call.body as { applicant_comment: string };
      comment = fields.applicant_comment;
      version++;
      return { id: recordId };
    }
    if (call.path === applicationPath) return {
      ...application, version, kind: "gate_opening", variant_id: "variant", variant_name: "Гостевой проезд",
      premises_id: "place", barrier_id: "barrier", plate_number: "123ABC02", applicant_comment: comment,
    };
  }, { start: `application_${recordId}` });
  await click("Изменить черновик");
  expect(await screen.findByLabelText("Комментарий")).toBeRequired();
  expect(screen.getByLabelText("Комментарий")).toHaveValue("Буду у второго въезда");
  expect(screen.queryByLabelText("Ссылка на трек")).not.toBeInTheDocument();
  change("Комментарий", "Буду у первого въезда");
  await click("Сохранить черновик");
  expect(await screen.findByText("Комментарий — Буду у первого въезда")).toBeInTheDocument();
  expect(calls.find(call => call.method === "PATCH")?.body).toMatchObject({
    variant_id: "variant", expected_version: 4, applicant_comment: "Буду у первого въезда", track_url: null,
  });
});

it("житель отвечает на уточнение по заявке из уведомления и находит закрытые заявки в архиве", async () => {
  let replied = false;
  const { calls } = await launchResident(call => {
    if (call.path === applicationPath) return {
      ...application, number: "ТЗА-1", version: replied ? 4 : 3, kind: "gate_opening",
      state: replied ? "in_work" : "need_clarification", actions: replied ? [] : ["answer"],
      messages: [{ id: "question", author_name: "Оператор", text: "Где вы ожидаете?" },
        ...(replied ? [{ id: "reply", author_name: "Житель", text: "У въезда" }] : [])],
    };
    if (call.path === applicationPath + "/actions") { replied = true; return {}; }
    if (call.path === applications) return {
      has_more: false,
      items: call.url.searchParams.get("archive") === "true"
        ? [{ ...application, kind: "gate_opening", state: "closed", number: "ТЗА-2" }] : [],
    };
  }, { start: `application_${recordId}` });
  expect(await screen.findByText("Где вы ожидаете?")).toBeInTheDocument();
  change("Действие", "answer");
  expect(button("Ответить на уточнение")).toBeDisabled();
  change("Сообщение или причина", "У въезда");
  await click("Ответить на уточнение");
  const thread = screen.getByRole("region", { name: "Переписка" });
  expect(await within(thread).findByText("У въезда")).toBeInTheDocument();
  expect(calls.find(call => call.path.endsWith("/actions"))?.body).toEqual({
    expected_version: 3, action: "answer", text: "У въезда",
  });
  await click("К списку");
  await click("Архив");
  expect(await screen.findByRole("button", { name: /ТЗА-2.*Закрыта/ })).toBeInTheDocument();
});
