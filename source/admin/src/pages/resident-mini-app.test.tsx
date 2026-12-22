import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { failure, launchResident, recordId, recordTime, requestList, sessionPath } from "../test/resident-mini-app";
import { mockTableScroll } from "../test/table-scroll";

const button = (name: string) => screen.getByRole("button", { name });
const requestPath = `/v1/requests/${recordId}`;
const requestCard = {
  id: recordId, number: "ТЗ-1", description: "Протечка", created_at: recordTime,
  version: 7, can_act_as_author: true, messages: [],
  confirmation: { version: 2, payload: { summary: "Кран заменён" } },
};

it("подписанный переход открывает профиль и загружает имя через сеанс Telegram", async () => {
  const { calls } = await launchResident(call => {
    if (call.path === "/v1/meta/me") return { person: { full_name: "Тестовый Житель" } };
  }, { start: "profile", url: `/?target=request_${recordId}` });

  expect(await screen.findByRole("heading", { name: "Профиль" })).toBeInTheDocument();
  expect(await screen.findByText("Тестовый Житель")).toBeInTheDocument();
  expect(button("Профиль")).toHaveAttribute("aria-pressed", "true");
  expect(calls.map(call => call.path)).toEqual([sessionPath, "/v1/meta/me"]);
  expect(calls[1]?.headers.get("authorization")).toMatch(/^Bearer /);
});

it("Mini App направляет незарегистрированного жителя в бот и завершает сеанс", async () => {
  const { calls, sdk } = await launchResident(call => {
    if (call.path === sessionPath && call.method === "DELETE") return {};
  }, { profile: "registration_required", language: "kk" });
  expect(await screen.findByRole("heading", { name: "Тіркелу қажет" })).toBeInTheDocument();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  fireEvent.click(button("Ботқа оралу"));
  await waitFor(() => expect(sdk.close).toHaveBeenCalledOnce());
  expect(sdk.ready).toHaveBeenCalledOnce();
  expect(calls.map(call => [call.method, call.path])).toEqual([
    ["POST", sessionPath], ["DELETE", sessionPath],
  ]);
});

it("Mini App восстанавливает вход после сбоя обмена и убирает защищённые экраны при 401", async () => {
  let attempts = 0;
  const { calls } = await launchResident(call => {
    if (call.path === sessionPath && ++attempts === 1) return failure(503, "INTERNAL");
    if (call.path === requestList) return failure(401, "UNAUTHENTICATED");
  });
  expect(await screen.findByText("Не удалось открыть кабинет")).toBeInTheDocument();
  fireEvent.click(button("Повторить"));
  expect(await screen.findByText("Откройте кабинет заново в Telegram. / Кабинетті Telegram-да қайта ашыңыз.")).toBeInTheDocument();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  const exchanges = calls.filter(call => call.path === sessionPath);
  expect(exchanges).toHaveLength(2);
  expect(exchanges[0]!.body).toEqual(exchanges[1]!.body);
  expect(calls.filter(call => call.path === requestList)).toHaveLength(1);
});

it("житель отправляет обращение с повтором того же запроса и видит карточку в списке", async () => {
  let attempts = 0;
  const { calls } = await launchResident(call => {
    if (call.path === "/v1/requests" && call.method === "POST") {
      if (++attempts === 1) return failure(503, "INTERNAL", "Временно недоступно");
      return requestCard;
    }
    if (call.path === requestList && attempts === 2) {
      return { items: [{ ...requestCard, state: "new" }], next_cursor: null };
    }
  });
  await screen.findByText("У вас пока нет обращений.");
  fireEvent.click(button("Новое обращение"));
  expect(button("Отправить")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Адрес или место"), { target: { value: " Подъезд 1 " } });
  fireEvent.change(screen.getByLabelText("Что произошло?"), { target: { value: " Протечка " } });
  fireEvent.click(button("Отправить"));
  expect(await screen.findByText("Временно недоступно")).toBeInTheDocument();
  fireEvent.click(button("Отправить"));
  expect(await screen.findByText("Обращение зарегистрировано ТЗ-1")).toBeInTheDocument();
  expect(await screen.findByText("Протечка")).toBeInTheDocument();
  const writes = calls.filter(call => call.method === "POST" && call.path === "/v1/requests");
  expect(writes.map(call => call.body)).toEqual(Array.from({ length: 2 }, () =>
    ({ kind: "request", text: "Протечка", source: "web", location_text: "Подъезд 1" })));
  expect(writes[0]!.headers.get("idempotency-key")).toBeTruthy();
  expect(writes[1]!.headers.get("idempotency-key")).toBe(writes[0]!.headers.get("idempotency-key"));
});

it("житель догружает обращения после ошибки, уже открытые строки остаются доступны", async () => {
  const intersect = mockTableScroll();
  let attempts = 0;
  const { calls } = await launchResident(call => {
    if (call.path !== requestList) return;
    if (!call.url.searchParams.has("cursor")) {
      return { items: [{ ...requestCard, state: "new" }], next_cursor: "next-page" };
    }
    if (++attempts === 1) return failure(503, "INTERNAL", "Нет связи");
    return {
      items: [{ ...requestCard, state: "new" }, { ...requestCard, id: "second", number: "ТЗ-2", state: "new" }],
      next_cursor: null,
    };
  });
  expect(await screen.findByRole("heading", { name: "ТЗ-1" })).toBeInTheDocument();
  intersect();
  expect(await screen.findByText("Нет связи")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "ТЗ-1" })).toBeInTheDocument();
  fireEvent.click(button("Повторить"));
  expect(await screen.findByRole("heading", { name: "ТЗ-2" })).toBeInTheDocument();
  expect(screen.getAllByRole("heading", { name: "ТЗ-1" })).toHaveLength(1);
  expect(calls.filter(call => call.path === requestList).map(call => call.url.searchParams.get("cursor")))
    .toEqual([null, "next-page", "next-page"]);
});

it.each([
  {
    label: "Ответить на уточнение", state: "need_clarification", action: "answer_clarification",
    field: "Ваш ответ", value: "После 18:00", expected: { payload: { answer: "После 18:00", source: "web" } }, after: "reviewing",
  },
  {
    label: "Подтвердить результат", state: "awaiting_confirmation", action: "confirm_result",
    expected: { payload: { confirmation_version: 2 } }, after: "closed",
  },
  {
    label: "Вернуть на доработку", state: "awaiting_confirmation", action: "return_result",
    field: "Причина возврата", value: "Течь осталась", expected: { reason: "Течь осталась", payload: { confirmation_version: 2 } }, after: "rework",
  },
])("карточка из бота позволяет выполнить действие «$label» и обновляет состояние", async entry => {
  let saved = false;
  const { calls } = await launchResident(call => {
    if (call.path === requestPath) return {
      ...requestCard, state: saved ? entry.after : entry.state, version: saved ? 8 : 7,
      messages: [{ id: "message", channel: "resident", text: "Когда удобно?" }],
    };
    if (call.path === requestPath + "/transitions" && call.method === "POST") {
      saved = true;
      return {};
    }
  }, { start: `request_${recordId}`, url: `/?target=poll_${recordId}` });
  expect(await screen.findByText(entry.state === "need_clarification" ? "Когда удобно?" : "Кран заменён")).toBeInTheDocument();
  fireEvent.click(button(entry.label));
  if (entry.field) {
    expect(button(entry.label)).toBeDisabled();
    fireEvent.change(screen.getByLabelText(entry.field), { target: { value: entry.value } });
  }
  fireEvent.click(button(entry.label));
  expect(await screen.findByText("Действие сохранено.")).toBeInTheDocument();
  expect(await screen.findByText("Протечка")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: entry.label })).not.toBeInTheDocument();
  const writes = calls.filter(call => call.path.endsWith("/transitions"));
  expect(writes).toHaveLength(1);
  expect(writes[0]!.headers.get("idempotency-key")).toBeTruthy();
  expect(writes[0]!.body).toEqual({ action: entry.action, expected_version: 7, ...entry.expected });
  fireEvent.click(button("К списку обращений"));
  expect(await screen.findByRole("heading", { name: "Мои обращения" })).toBeInTheDocument();
});

it("Mini App снимает доступное действие после конфликта версии обращения", async () => {
  let stale = false;
  const { calls } = await launchResident(call => {
    if (call.path === requestPath) {
      return { ...requestCard, state: stale ? "closed" : "awaiting_confirmation", version: stale ? 8 : 7 };
    }
    if (call.path === requestPath + "/transitions") {
      stale = true;
      return failure(409, "CONCURRENT_MODIFICATION");
    }
  }, { start: `request_${recordId}` });
  fireEvent.click(await screen.findByRole("button", { name: "Подтвердить результат" }));
  fireEvent.click(button("Подтвердить результат"));
  expect(await screen.findByText("Состояние обращения изменилось.")).toBeInTheDocument();
  expect(await screen.findByText("Закрыта")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Подтвердить результат" })).not.toBeInTheDocument();
  expect(calls.filter(call => call.path === requestPath)).toHaveLength(2);
});

it.each([
  ["request", "/v1/requests", "Обращение недоступно."],
  ["application", "/v1/resident/access-applications", "Заявка недоступна."],
  ["incident", "/v1/incidents", "Оповещение недоступно."],
  ["outage", "/v1/publications", "Оповещение недоступно."],
  ["poll", "/v1/polls", "Опрос недоступен."],
])("Mini App скрывает недоступную карточку из пересланной ссылки %s", async (kind, path, message) => {
  const { calls } = await launchResident(call => {
    if (call.path === `${path}/${recordId}`) return failure(404, "NOT_FOUND");
  }, { start: `${kind}_${recordId}` });
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(calls.map(call => call.path)).toEqual([sessionPath, `${path}/${recordId}`]);
});
