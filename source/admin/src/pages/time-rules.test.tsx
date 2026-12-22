import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {TimeRulesPage} from "./time-rules";
import {apiFetch} from "@munar/client/api";
import {ruleContract} from "../../../core/src/domains/timing/contracts";
import {getButton} from "../test/buttons";
vi.mock("@munar/client/api",()=>({apiFetch:vi.fn()}));
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.clearAllMocks();});
it("ZAY-04: регламент охраны сохраняет минуты реакции и упреждение", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [{
    key: "gate_response", version: null, params: null, kind: "operational", contract: ruleContract("gate_response"),
  }] });
  render(<TimeRulesPage />);
  const row = (await screen.findByText("Реакция охраны на открытие шлагбаума")).closest("tr")!;
  fireEvent.click(within(row).getByRole("button", { name: "Новая версия" }));
  fireEvent.change(screen.getByLabelText("Срок реакции, минут"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Начать отсчёт за, минут до приезда"), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText("Причина изменения"), { target: { value: "Первый регламент охраны" } });
  fireEvent.click(getButton("Сохранить версию"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/time-rules/gate_response", {
    method: "POST",
    body: { params: { hours: 2 / 60, clock: "calendar", advance_minutes: 5 }, reason: "Первый регламент охраны" },
  }));
});
it("FIN-04: ненастроенные сроки финансовых отчётов имеют понятные названия",async()=>{
 vi.mocked(apiFetch).mockResolvedValue({items:["financial_monthly_publication","financial_annual_publication"].map(key=>({id:null,key,version:null,params:null,contract:ruleContract(key)}))});
 render(<TimeRulesPage/>);
 expect(await screen.findByText("Размещение месячного финансового отчёта")).toBeInTheDocument();
 expect(screen.getByText("Размещение годового финансового отчёта")).toBeInTheDocument();
 expect(screen.getAllByText(/Не настроен/)).toHaveLength(2);
});
it("TIM-02: условия видны, новая длительность не отправляет клиентский контракт",async()=>{
 const contract=ruleContract("author_reminder");
 vi.mocked(apiFetch).mockResolvedValue({items:[{id:"rule",key:"author_reminder",version:2,kind:"operational",created_at:"2026-10-17T10:00:00Z",params:{hours:48,clock:"calendar",contract},contract}]});
 render(<TimeRulesPage/>);
 await screen.findByText("Напоминание автору");
 fireEvent.click(screen.getByRole("button",{name:"Напоминание автору"}));
 expect(await screen.findByText(/Начало: Передача конкретной версии/)).toBeInTheDocument();
 expect(screen.getAllByText(/Напомнить автору без автоматического закрытия/).length).toBeGreaterThan(0);
 fireEvent.click(screen.getByRole("button",{name:"Новая версия"}));
 fireEvent.change(screen.getByLabelText("Причина изменения"),{target:{value:"Изменение срока"}});
 fireEvent.click(screen.getByRole("button",{name:"Сохранить версию"}));
 await waitFor(()=>expect(vi.mocked(apiFetch).mock.calls.some(([,options])=>options?.method==="POST")).toBe(true));
 const [,options]=vi.mocked(apiFetch).mock.calls.find(([,o])=>o?.method==="POST")!;
 expect(options?.body).toMatchObject({params:{hours:48,clock:"calendar"},reason:"Изменение срока"});
 expect((options?.body as {params:object}).params).not.toHaveProperty("contract");
},15000);

it("ненастроенный регламент не показывает фиктивную историю",async()=>{
 vi.mocked(apiFetch).mockResolvedValue({items:[{id:null,key:"task_accept",version:null,params:null,contract:ruleContract("task_accept")}]});
 render(<TimeRulesPage/>);
 await screen.findByText("Ожидание принятия задания");
 fireEvent.click(screen.getByRole("button",{name:"Ожидание принятия задания"}));
 expect(await screen.findByText(/Начало: Направление нового назначения/)).toBeInTheDocument();
 expect(screen.getByText("Не настроен")).toBeInTheDocument();
 expect(screen.queryByText(/Invalid Date|Начальная настройка/)).not.toBeInTheDocument();
});

it("TIM: переход к общему графику сохраняет черновик правила", async () => {
 vi.mocked(apiFetch).mockResolvedValue({items:[
  {id:"rule",key:"dispute_total",version:1,params:{hours:36,clock:"working"}},
  {id:"schedule",key:"work_schedule",version:1,params:{hours:0,clock:"calendar",start:8,end:20,timezone:"Asia/Almaty",days:[1,2,3,4,5]}},
 ]});
 render(<TimeRulesPage/>);
 await screen.findByText("Общий срок спора");
 // Кнопки ищем суженными запросами (строка таблицы, шторка): role-запрос по всей
 // странице AntD пересчитывает доступные имена всех узлов (dom-accessibility-api),
 // каждый шаг дергает getComputedStyle jsdom по ~1000 правилам CSS-in-JS —
 // на CI это выходило за 15-секундный лимит (см. AGENTS.md «Проверки интерфейса в jsdom»).
 const ruleRow = screen.getByText("Общий срок спора").closest("tr")!;
 fireEvent.click(within(ruleRow).getByRole("button",{name:"Новая версия"}));
 fireEvent.change(screen.getByLabelText("Причина изменения"),{target:{value:"Черновик причины"}});
 fireEvent.click(getButton("Открыть общий график"));
 await waitFor(() => expect(screen.getByRole("dialog",{name:"Рабочий график"})).toBeVisible());
 expect(screen.getByLabelText("Открытие, час")).toBeEnabled();
 expect(screen.getByLabelText("Часовой пояс")).toBeEnabled();
 fireEvent.click(getButton("Отмена"));
 await waitFor(() => expect(screen.getByRole("dialog",{name:"Общий срок спора"})).toBeVisible());
 expect(screen.getByLabelText("Причина изменения")).toHaveValue("Черновик причины");
 expect(vi.mocked(apiFetch).mock.calls.some(([,o]) => o?.method === "POST")).toBe(false);
},15000);

it("ZAY-03: сроки обработки видны в календарных часах и сохраняются с календарным отсчётом", async () => {
  const rules = [
    ["permanent_vehicle_processing", "Постоянный доступ в ЖК", 24],
    ["parking_access_processing", "Постоянный доступ на паркинг", 24],
    ["entrance_pass_issue", "Постоянный доступ в подъезд", 24],
    ["cleaning_processing", "Клининг", 8],
  ] as const;
  vi.mocked(apiFetch).mockResolvedValue({ items: rules.map(([key, , hours]) => ({
    key, version: 1, params: { hours, clock: "calendar" }, kind: "operational", contract: ruleContract(key),
  })) });
  render(<TimeRulesPage />);

  for (const [, label, hours] of rules) {
    const row = await screen.findByRole("row", { name: new RegExp(label) });
    expect(within(row).getByText(`${hours} календарных ч`)).toBeInTheDocument();
  }
  const cleaning = screen.getByRole("row", { name: /Клининг/ });
  fireEvent.click(within(cleaning).getByRole("button", { name: "Новая версия" }));
  expect(screen.getByLabelText("Срок обработки, календарных часов")).toHaveValue("8");
  fireEvent.change(screen.getByLabelText("Причина изменения"), { target: { value: "Уточнение срока" } });
  fireEvent.click(getButton("Сохранить версию"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/registry/time-rules/cleaning_processing", {
    method: "POST", body: { params: { hours: 8, clock: "calendar" }, reason: "Уточнение срока" },
  }));
});

it("показывает русские названия аварийных регламентов и читабельную длительность", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [
    { key: "emergency_primary", version: 1, params: { hours: 1 / 6, clock: "calendar" } },
    { key: "emergency_reserve", version: 1, params: { hours: 1 / 6, clock: "calendar" } },
    { key: "incident_update_escalation", version: 1, params: { hours: 2, clock: "calendar" } },
  ] });
  render(<TimeRulesPage />);

  expect(await screen.findByRole("button", { name: "Принятие аварийного сигнала основным дежурным" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Принятие аварийного сигнала резервным дежурным" })).toBeInTheDocument();
  const escalation = screen.getByRole("row", { name: /Уведомление председателя о просроченном обновлении по аварии/ });
  expect(within(escalation).getByText("2 календарных ч")).toBeInTheDocument();
  expect(screen.getAllByText("10 мин календарного времени")).toHaveLength(2);
});

it("TIM-05: карточка показывает дни и пример по действующей версии графика", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [{
    id: "schedule", key: "work_schedule", version: 2, created_at: "2026-10-17T10:00:00Z",
    params: { start: 9, end: 17, days: [0, 1, 3], timezone: "Asia/Almaty" },
  }] });
  render(<TimeRulesPage />);
  fireEvent.click(await screen.findByText("Рабочий график"));
  const dialog = within(await screen.findByRole("dialog"));
  const summary = dialog.getByRole("region", { name: "Действующий график" });
  expect(summary).toHaveTextContent("09:00 — 17:00");
  expect(summary).toHaveTextContent("Пн, Ср, Вс");
  expect(dialog.getByText(/один час пройдёт сегодня/)).toHaveTextContent(/16:00.*10:00/);
  expect(dialog.getByText("История изменений").closest("details")).not.toHaveAttribute("open");
});
