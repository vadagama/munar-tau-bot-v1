import { MemoryRouter, useNavigate } from "react-router-dom";
import { act } from "@testing-library/react";
import { PAGE_REFRESH_EVENT } from "../lib/use-page-refresh";
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {TasksPage} from "./tasks";
import {ApiClientError, apiFetch} from "../lib/api";
vi.mock("../lib/api",async importOriginal=>({
  ...await importOriginal<typeof import("../lib/api")>(),
  apiFetch:vi.fn(),
}));
const roleHarness = vi.hoisted(() => ({ roles: ["executor"] }));
vi.mock("../lib/identity",()=>({useCabinetIdentity:()=>({identity:{me:{person:{id:"worker"}}},roles:roleHarness.roles})}));
beforeEach(()=>{roleHarness.roles = ["executor"];localStorage.clear();});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.clearAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
function enabledButton(container: HTMLElement, name: string) {
 // The label uniquely identifies a native button. Avoid a full accessible-tree
 // scan and computed styles for every repeated click in the large AntD drawer.
 const buttons = within(container).getAllByText(name, {selector:"button > span"})
   .map(label => label.closest("button")!)
   .filter(button => !button.disabled);
 expect(buttons).toHaveLength(1);
 return buttons[0]!;
}
const task={id:"t",number:"ЗД-1",title:"Замена крана",instruction:"Проверить герметичность",due_at:"2026-12-01T12:00:00Z",state:"awaiting_acceptance",version:1,can_execute:true,can_manage:false,log:[]};
it.each(["administrator", "chairman"])("%s отменяет обязательное задание, указав только причину", async role => {
 roleHarness.roles = [role];
 let card = {...task, is_required:true, can_manage:true, can_execute:false};
 vi.mocked(apiFetch).mockImplementation(async (path, opts) => {
   if (path === "/v1/tasks") return {items:[card]};
   if (opts?.method === "POST") card = {...card,state:"canceled",version:2};
   return card;
 });
 render(<MemoryRouter><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Отменить",{selector:"button > span"}));
 const reason = await screen.findByLabelText("Причина / основание");
 expect(screen.getByRole("dialog").querySelector(".card-drawer-content[inert]:not([hidden])")).toBeInTheDocument();
 fireEvent.change(reason,{target:{value:"Работа больше не требуется"}});
 const form = reason.closest("form")!;
 expect(within(form).getAllByRole("textbox")).toEqual([reason]);
 expect(within(form).queryByRole("checkbox")).toBeNull();
 expect(within(form).queryByRole("combobox")).toBeNull();
 fireEvent.click(enabledButton(form,"Отменить"));
 await waitFor(()=>expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions",expect.objectContaining({
   body:{action:"cancel",reason:"Работа больше не требуется",version:1},
 })));
});
it.each(["executor", "duty", "finance", "doc_reviewer", "tech_admin"])("назначенный %s принимает с версией и ключом; управление скрыто",async(role)=>{
  roleHarness.roles = [role];
  vi.mocked(apiFetch).mockImplementation(async (path,opts)=>{
    if(path==="/v1/tasks")return {items:[task]};
    if(path.endsWith("/transitions"))return {...task,state:"accepted",version:2};
    if(path==="/v1/tasks/t")return task;
    throw new Error(`Unexpected ${path} ${opts?.method}`);
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
  fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
  fireEvent.click(await screen.findByText("Принять",{selector:"button > span"}));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  const dialog=screen.getByRole("dialog");
  fireEvent.click(enabledButton(dialog,"Принять"));
  await waitFor(()=>expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions",expect.objectContaining({method:"POST",body:{action:"accept",version:1},idempotencyKey:expect.any(String)})));
  expect(screen.queryByText("Создать задание")).toBeNull();
  expect(screen.queryByText("Снять назначение")).toBeNull();
});
it("при отзыве доступа очищает старую карточку",async()=>{
  let deny=false;
  vi.mocked(apiFetch).mockImplementation(async path=>{
    if(path==="/v1/tasks")return {items:[task]};
    if(deny)throw new Error("Задание недоступно");
    return task;
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
  fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
  await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });deny=true;
  fireEvent.click(screen.getByText("ЗД-1",{selector:"button > span"}));
  await screen.findByText("Задание недоступно");
  expect(screen.queryByText("Проверить герметичность")).toBeNull();
});
it("председатель принимает свой отчёт с явным решением по отсутствующему доказательству",async()=>{
 roleHarness.roles = ["chairman"];
 const reviewed={...task,state:"on_review",can_execute:true,can_manage:true,can_approve:true,assignee_person_id:"worker",reports:[{id:"report",created_by:"worker",version:2,performed_work:"Замена",result:"Течь устранена",limitations:"",evidence:[],missing_evidence:["Фото"]}]};
 vi.mocked(apiFetch).mockImplementation(async(path,opts)=>{
  if(path==="/v1/tasks")return {items:[reviewed]};
  if(opts?.method==="POST")return {...reviewed,state:"accepted_admin"};
  return reviewed;
 });
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Принять результат",{selector:"button > span"}));
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 const dialog=screen.getByRole("dialog");
 const submit=enabledButton(dialog,"Принять результат");
 fireEvent.click(submit);
 await within(dialog).findByText("Подтвердите проверку",{}, {timeout:3000});
 expect(vi.mocked(apiFetch).mock.calls.some(([,opts])=>opts?.method==="POST")).toBe(false);
 fireEvent.click(screen.getByLabelText("Результат и чек-лист проверены"));
 fireEvent.change(screen.getByLabelText("Решение по отсутствующему доказательству: Фото"),{target:{value:"Осмотрено на месте"}});
 fireEvent.click(submit);
 await waitFor(()=>expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions",expect.objectContaining({body:expect.objectContaining({report_version:2,result_checked:true,evidence_decisions:[{requirement_id:"Фото",reason:"Осмотрено на месте"}]})})));
});

it("администратор-исполнитель возвращает свой отчёт на доработку с единым полем замечаний",async()=>{
 roleHarness.roles = ["administrator", "executor"];
 const own={...task,state:"on_review",can_manage:true,can_approve:false,reports:[{version:2,result:"Течь устранена"}]};
 vi.mocked(apiFetch).mockImplementation(async path=>path==="/v1/tasks"?{items:[own]}:own);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
 expect(screen.queryByRole("button",{name:"Принять результат"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Вернуть на доработку"}));
 const editor = within(await screen.findByRole("region", { name: "Вернуть на доработку" }));
 expect(editor.queryByLabelText("Причина / основание")).not.toBeInTheDocument();
 fireEvent.change(editor.getByLabelText("Ожидаемый результат исправления"), { target: { value: "Проверить соединение повторно" } });
 fireEvent.change(editor.getByLabelText("Срок исправления"), { target: { value: "30.12.2026 15:00" } });
 fireEvent.click(editor.getByRole("button", { name: "Вернуть на доработку" }));
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions", expect.objectContaining({
   body: expect.objectContaining({
     action: "return", expected_result: "Проверить соединение повторно", reason: "Проверить соединение повторно", report_version: 2,
   }),
 })));
});

it("при возврате принятого задания передаёт влияние на зависимости из поля ожидаемого результата", async () => {
 const accepted = { ...task, state: "accepted_admin", can_manage: true, reports: [{ version: 2, result: "Течь устранена" }] };
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? { items: [accepted] } : accepted);
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 fireEvent.click(await screen.findByRole("button", { name: "Вернуть на доработку" }));
 const editor = within(await screen.findByRole("region", { name: "Вернуть на доработку" }));
 expect(editor.queryByLabelText("Влияние возврата на зависимые задания")).not.toBeInTheDocument();
 expect(editor.getByText("Укажите также, как возврат повлияет на зависимые задания.")).toBeVisible();
 const result = "Проверить соединение повторно. Зависимые работы перенести до проверки.";
 fireEvent.change(editor.getByLabelText("Ожидаемый результат исправления"), { target: { value: result } });
 fireEvent.change(editor.getByLabelText("Срок исправления"), { target: { value: "30.12.2026 15:00" } });
 fireEvent.click(editor.getByRole("button", { name: "Вернуть на доработку" }));
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions", expect.objectContaining({
   body: expect.objectContaining({ action: "return", report_version: 2, reason: result, expected_result: result, dependency_review: result }),
 })));
});

it("доска заданий: состояния в колонках, карточка открывает задание",async()=>{
  vi.mocked(apiFetch).mockImplementation(async path=>path==="/v1/tasks"?{items:[task]}:task);
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
  fireEvent.click(await screen.findByRole("radio",{name:"Доска"}));
  expect(await screen.findByText("Ожидает принятия")).toBeInTheDocument();
  expect(screen.getByText("Замена крана")).toBeInTheDocument();
  fireEvent.click(screen.getByText("ЗД-1"));
  expect(await screen.findByText("Проверить герметичность", { selector: ".process-card-description" })).toBeInTheDocument();
});

it("короткое действие задания остаётся в карточке и отмена возвращает к инструкции",async()=>{
 vi.mocked(apiFetch).mockImplementation(async path=>path==="/v1/tasks"?{items:[task]}:task);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
 const drawer=screen.getByRole("dialog");
 fireEvent.click(within(drawer).getByText("Принять",{selector:"button > span"}));
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 expect(within(drawer).getByText("Проверить герметичность", { selector: ".process-card-description" })).toBeInTheDocument();
 fireEvent.click(within(drawer).getByText("Отмена",{selector:"button > span"}));
 expect(within(drawer).getByRole("button",{name:"Принять"})).toBeInTheDocument();
 expect(vi.mocked(apiFetch).mock.calls.some(([,opts])=>opts?.method==="POST")).toBe(false);
});

it("отчёт открывается над видимой заблокированной карточкой, отмена возвращает к заданию",async()=>{
 const inProgress={...task,state:"in_progress"};
 vi.mocked(apiFetch).mockImplementation(async path=>path==="/v1/tasks"?{items:[inProgress]}:inProgress);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
 const drawer=screen.getByRole("dialog");
 fireEvent.click(within(drawer).getByText("Отправить отчёт",{selector:"button > span"}));
 await screen.findByLabelText("Результат");
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 const background = drawer.querySelector(".card-drawer-content");
 expect(background).toHaveAttribute("inert");
 expect(background).not.toHaveAttribute("hidden");
 expect(within(drawer).queryByLabelText("Выполненный объём")).not.toBeInTheDocument();
 fireEvent.click(within(drawer).getByText("Отмена",{selector:"button > span"}));
 expect(background).not.toHaveAttribute("inert");
 expect(within(drawer).queryByLabelText("Результат")).toBeNull();
 expect(within(drawer).getByText("Проверить герметичность", { selector: ".process-card-description" })).toBeInTheDocument();
 expect(vi.mocked(apiFetch).mock.calls.some(([,opts])=>opts?.method==="POST")).toBe(false);
});

it.each([true, false])("отчёт с одним полем результата и сохранённым фото: %s", async hasPhoto => {
 vi.setSystemTime(new Date(2026, 11, 7, 9, 45, 19));
 const card = {
   ...task,
   state: "in_progress",
   required_evidence: [
     { id: "Акт", kind: "file", required: true },
     { id: "Фото", kind: "photo", required: true },
   ],
   pending_files: [
     ...(hasPhoto ? [{ id: "photo", filename: "photo.png", status: "complete", mime: "image/png" }] : []),
     { id: "act", filename: "act.pdf", status: "complete", mime: "application/pdf" },
   ],
 };
 vi.mocked(apiFetch).mockImplementation(async (path, options) => {
   if (path === "/v1/tasks") return { items: [card] };
   if (options?.method === "POST") return { ...card, state: "on_review" };
   return card;
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 fireEvent.click(await screen.findByRole("button", { name: "Отправить отчёт" }));
 fireEvent.change(await screen.findByLabelText("Результат"), { target: { value: "Кран заменён" } });
 const performedAt = screen.getByLabelText("Время выполнения (местное)");
 expect(performedAt).toHaveValue("07.12.2026 09:45");
 if (!hasPhoto) fireEvent.change(performedAt, { target: { value: "2026-12-06T12:00" } });
 const editor = within(screen.getByRole("region", { name: "Отчёт исполнителя" }));
 expect(editor.queryByLabelText("Оставшиеся ограничения")).not.toBeInTheDocument();
 expect(editor.queryByLabelText("Сохранённые файлы")).not.toBeInTheDocument();
 expect(editor.queryByLabelText(/Причина отсутствия доказательств/)).not.toBeInTheDocument();
 fireEvent.click(editor.getByRole("button", { name: "Отправить отчёт" }));
 if (!hasPhoto) {
   const reason = await editor.findByLabelText("Причина отсутствия доказательств (Фото)");
   expect(apiFetch).not.toHaveBeenCalledWith("/v1/tasks/t/reports", expect.anything());
   fireEvent.change(reason, { target: { value: "Фото сделать не удалось" } });
   fireEvent.click(editor.getByRole("button", { name: "Отправить отчёт" }));
 }
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/reports", expect.objectContaining({
   body: expect.objectContaining({
     performed_work: "Кран заменён",
     result: "Кран заменён",
     performed_at: new Date(hasPhoto ? "2026-12-07T09:45" : "2026-12-06T12:00").toISOString(),
     limitations: "",
     evidence: [
       { requirement_id: "Акт", attachment_ids: ["act"] },
       hasPhoto
         ? { requirement_id: "Фото", attachment_ids: ["photo"] }
         : { requirement_id: "Фото", attachment_ids: [], missing_reason: "Фото сделать не удалось" },
     ],
   }),
 })));
});

it.each([false, true])("вложения остаются локальными до отправки, повтор после ошибки: %s", async retry => {
 vi.stubGlobal("URL", class extends URL {
   static override createObjectURL = vi.fn(() => "blob:task-photo");
   static override revokeObjectURL = vi.fn();
 });
 const card = { ...task, state: "in_progress", required_evidence: [],
   pending_files: [{ id: "old", filename: "Старый.pdf", size_bytes: 10, status: "complete", mime: "application/pdf" }],
 };
 const photo = new File(["photo"], "Ремонт.png", { type: "image/png" });
 const document = new File(["document"], "Акт.pdf", { type: "application/pdf" });
 const remove = new File(["extra"], "Лишнее.png", { type: "image/png" });
 let failDocument = retry;
 vi.mocked(apiFetch).mockImplementation(async (path, options) => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/files/upload-url") {
     const name = (options?.body as { filename: string }).filename;
     return { attachment_id: name === photo.name ? "photo" : name === document.name ? "act" : "extra" };
   }
   if (path === "/v1/tasks/t") return card;
   if (path === "/v1/files/act/complete" && failDocument) throw new Error("Хранилище временно недоступно");
   return {};
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 fireEvent.click(await screen.findByRole("button", { name: "Отправить отчёт" }));
 const editor = within(screen.getByRole("region", { name: "Отчёт исполнителя" }));
 const picker = editor.getByRole("button", { name: "Добавить фото или документы" });
 fireEvent.change(picker.parentElement!.querySelector("input[type=file]")!, {
   target: { files: [photo, document, remove] },
 });
 await waitFor(() => expect(picker).toBeEnabled());
 expect(within(editor.getByRole("list", { name: "Файлы отчёта" })).getAllByRole("listitem")).toHaveLength(4);
 fireEvent.click(editor.getByRole("button", { name: "Открыть фото Ремонт.png" }));
 const preview = await screen.findByRole("dialog", { name: "Ремонт.png" });
 expect(within(preview).getByRole("img", { name: "Ремонт.png" })).toBeInTheDocument();
 fireEvent.click(within(preview).getByRole("button", { name: "Закрыть" }));
 await waitFor(() => expect(preview).not.toBeInTheDocument());
 fireEvent.click(editor.getByRole("button", { name: "Убрать файл Лишнее.png" }));
 expect(editor.queryByText("Лишнее.png")).not.toBeInTheDocument();
 expect(vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === "POST" || options?.method === "DELETE")).toEqual([]);
 fireEvent.click(editor.getByRole("button", { name: "Убрать файл Старый.pdf" }));
 await waitFor(() => expect(editor.queryByText("Старый.pdf")).not.toBeInTheDocument());
 expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/report-files/old", { method: "DELETE" });
 fireEvent.change(editor.getByLabelText("Результат"), { target: { value: "Ремонт выполнен" } });
 fireEvent.change(editor.getByLabelText("Время выполнения (местное)"), { target: { value: "2026-12-06T12:00" } });
 fireEvent.click(editor.getByRole("button", { name: "Отправить отчёт" }));
 if (retry) {
   expect(await editor.findByRole("alert")).toHaveTextContent("Акт.pdf");
   expect(apiFetch).not.toHaveBeenCalledWith("/v1/tasks/t/reports", expect.anything());
   failDocument = false;
   fireEvent.click(editor.getByRole("button", { name: "Отправить отчёт" }));
 }
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/reports", expect.objectContaining({
   body: expect.objectContaining({ evidence: [], additional_attachment_ids: ["photo", "act"] }),
 })));
 expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/files/upload-url")).toHaveLength(2);
 expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/files/photo/upload")).toHaveLength(1);
});

it("возврат из шаблона по query открывает задание и сохраняет список под карточкой", async () => {
  window.history.replaceState(null, "", "/tasks?task=t");
  try {
    vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? {items:[task]} : task);
    render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
    await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
    fireEvent.click(screen.getByRole("button", {name:"Закрыть карточку"}));
    expect(await screen.findByRole("button", {name:"ЗД-1"})).toBeInTheDocument();
    expect(window.location.search).toBe("");
 } finally {
    window.history.replaceState(null, "", "/");
 }
});

it("409 обновляет версию задания, сохраняет ввод и требует повторного подтверждения", async () => {
 let reads=0, writes=0;
 vi.mocked(apiFetch).mockImplementation(async (path, options) => {
   if(path==="/v1/tasks") return {items:[task]};
   if(path==="/v1/tasks/t") return {...task,version:++reads===1?1:2};
   if(path==="/v1/tasks/t/transitions" && options?.method==="POST") {
     writes++;
     if(writes===1) throw Object.assign(new Error("Объект изменён"),{status:409});
     return {...task,state:"declined",version:3};
 }
   throw new Error(`Unexpected ${path}`);
 });
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Не могу выполнить",{selector:"button > span"}));
 fireEvent.change(screen.getByLabelText("Причина / основание"),{target:{value:"Нет нужного оборудования"}});
 fireEvent.click(enabledButton(screen.getByRole("dialog"),"Не могу выполнить"));
 await within(screen.getByRole("dialog")).findByText(/Данные обновлены, ваш ввод сохранён/);
 expect(screen.getByLabelText("Причина / основание")).toHaveValue("Нет нужного оборудования");
 expect(writes).toBe(1);
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 fireEvent.click(enabledButton(screen.getByRole("dialog"),"Не могу выполнить"));
 await waitFor(()=>expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions",expect.objectContaining({
   body:expect.objectContaining({action:"decline",version:2,reason:"Нет нужного оборудования"})
 })));
});

it("вложенная форма связи найденной проблемы остаётся в карточке и защищает решение от потери", async () => {
 const row={...task,can_manage:true,log:[{id:"problem",meta:{action:"found_problem",location:"Подвал",description:"Найдена течь"}}]};
 vi.mocked(apiFetch).mockImplementation(async path=>path==="/v1/tasks"?{items:[row]}:row);
 // rc-motion проходит подготовку через RAF. В jsdom после предыдущих
 // Drawer кадровый цикл может задержаться; даём ему детерминированный таймер.
 vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => window.setTimeout(() => callback(performance.now()), 0));
 vi.spyOn(window, "cancelAnimationFrame").mockImplementation(handle => window.clearTimeout(handle));
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Связать с заданием",{selector:"button > span"}));
 const field=await screen.findByLabelText("Решение администратора");
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 fireEvent.change(field,{target:{value:"Поручить сантехнику"}});
 fireEvent.click(screen.getByText("Отмена",{selector:"button > span"}));
 await waitFor(() => expect(screen.getByText("Выйти без сохранения?")).toBeInTheDocument());
 fireEvent.click(screen.getByText("Продолжить редактирование",{selector:"button > span"}));
 expect(field).toHaveValue("Поручить сантехнику");
 fireEvent.click(screen.getByText("Отмена",{selector:"button > span"}));
 fireEvent.click(screen.getByText("Выйти без сохранения",{selector:"button > span"}));
 expect(screen.queryByLabelText("Решение администратора")).toBeNull();
 expect(screen.getByText("Найдена течь")).toBeVisible();
});

it("загрузка вариантов найденной проблемы блокирует запуск второго действия карточки", async () => {
 const row={...task,can_manage:true,log:[{id:"problem",meta:{action:"found_problem",location:"Подвал",description:"Найдена течь"}}]};
 let listReads=0;
 let release!: (value:{items:typeof row[]})=>void;
 const delayed=new Promise<{items:typeof row[]}>(resolve=>{release=resolve;});
 vi.mocked(apiFetch).mockImplementation(async path=>{
   if(path==="/v1/tasks") return ++listReads===1?{items:[row]}:delayed;
   return row;
 });
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Связать с заданием",{selector:"button > span"}));
 try {
   expect(screen.getByRole("button",{name:"Не могу выполнить"})).toBeDisabled();
   expect(screen.getAllByRole("dialog")).toHaveLength(1);
 } finally {
   release({items:[row]});
 }
});

it("отзыв доступа при обновлении после действия убирает сохранённую старую карточку", async () => {
 let reads=0;
 vi.mocked(apiFetch).mockImplementation(async (path, options) => {
   if(path==="/v1/tasks") return {items:[task]};
   if(path==="/v1/tasks/t/transitions" && options?.method==="POST") return {...task,state:"accepted",version:2};
   if(path==="/v1/tasks/t") {
     if(++reads===1) return task;
     throw Object.assign(new Error("Доступ к заданию отозван"),{status:403});
 }
   throw new Error(`Unexpected ${path}`);
 });
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 fireEvent.click(await screen.findByText("Принять",{selector:"button > span"}));
 fireEvent.click(enabledButton(screen.getByRole("dialog"),"Принять"));
 await screen.findByText("Доступ к заданию отозван");
 expect(reads).toBe(2); // Первое чтение карточки и ровно одно отказавшее обновление.
 expect(vi.mocked(apiFetch).mock.calls.filter(([path,options])=>path==="/v1/tasks/t/transitions" && options?.method==="POST")).toHaveLength(1);
 await waitFor(()=>expect(screen.queryByText("Проверить герметичность")).toBeNull());
});

it("обновление перечитывает список без закрытия карточки", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? { items: [task] } : task);
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  fireEvent.click(await screen.findByText("ЗД-1", { selector: "button > span" }));
  await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
  const before = vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/tasks").length;
  await act(async () => { window.dispatchEvent(new Event(PAGE_REFRESH_EVENT)); });
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/tasks")).toHaveLength(before + 1);
  expect(screen.getByText("Проверить герметичность", { selector: ".process-card-description" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Обновить" })).toBeNull();
});

it("создание задания доступно до завершения загрузки списка", async () => {
  roleHarness.roles = ["chairman"];
  let resolveList!: (value: unknown) => void;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/tasks") return new Promise(resolve => { resolveList = resolve; });
    return { items: [] };
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  const create = screen.getByRole("button", { name: "Создать задание" });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  await act(async () => { resolveList({ items: [task] }); });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("карточка задания содержит обратную ссылку на доступное обращение", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path === "/v1/tasks") return { items: [task] };
    return { ...task, linked_request: { id: "r", number: "З-42" } };
 });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  fireEvent.click(await screen.findByText("ЗД-1", { selector: "button > span" }));
  expect(await screen.findByRole("link", { name: "З-42" })).toHaveAttribute("href", "/requests?request=r");
});

it("исполнитель виден в таблице и подписан на доске, отсутствие назначения явно указано", async () => {
  const assigned = { ...task, assignee_person_id: "worker", assignee_name: "Мастер ОСИ" };
  const unassigned = { ...task, id: "t2", number: "ЗД-2", assignee_person_id: null, assignee_name: null };
  vi.mocked(apiFetch).mockResolvedValue({ items: [assigned, unassigned] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  expect(await screen.findByRole("columnheader", { name: "Исполнитель" })).toBeInTheDocument();
  expect(await screen.findByRole("cell", { name: "Мастер ОСИ" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Не назначен" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Доска" }));
  expect(await screen.findByText("Исполнитель: Мастер ОСИ")).toBeInTheDocument();
  expect(screen.getByText("Исполнитель: не назначен")).toBeInTheDocument();
});

it("фильтр исполнителя работает в таблице и на доске, поддерживает отсутствие назначения и сброс", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [
    { ...task, assignee_person_id: "worker", assignee_name: "Мастер ОСИ" },
    { ...task, id: "t2", number: "ЗД-2", assignee_person_id: "other", assignee_name: "Другой мастер" },
    { ...task, id: "t3", number: "ЗД-3", assignee_person_id: null, assignee_name: null },
  ] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  await screen.findByText("ЗД-3", { selector: "button > span" });
  const filter = screen.getByRole("combobox", { name: "Фильтр по исполнителю" });
  fireEvent.mouseDown(filter);
  fireEvent.click(await screen.findByText("Мастер ОСИ", { selector: ".field-select-item-option-content" }));
  expect(screen.getByText("ЗД-1", { selector: "button > span" })).toBeInTheDocument();
  expect(screen.queryByText("ЗД-2", { selector: "button > span" })).not.toBeInTheDocument();
  expect(screen.queryByText("ЗД-3", { selector: "button > span" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Доска" }));
  expect(await screen.findByText("ЗД-1")).toBeInTheDocument();
  expect(screen.queryByText("ЗД-2")).not.toBeInTheDocument();
  fireEvent.mouseDown(filter);
  fireEvent.click(await screen.findByText("Без исполнителя", { selector: ".field-select-item-option-content" }));
  expect(screen.getByText("ЗД-3")).toBeInTheDocument();
  expect(screen.queryByText("ЗД-1")).not.toBeInTheDocument();
  fireEvent.mouseDown(filter.closest(".field-select")!.querySelector(".field-select-clear")!);
  expect(screen.getByText("ЗД-1")).toBeInTheDocument();
  expect(screen.getByText("ЗД-2")).toBeInTheDocument();
  expect(screen.getByText("ЗД-3")).toBeInTheDocument();
});

it("поиск, состояние и даты создания совместно фильтруют таблицу и доску", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [
    { ...task, id: "a", number: "ЗД-100", title: "Кран", instruction: "Устранить течь", created_at: "2026-10-20T19:00:00Z" },
    { ...task, id: "b", number: "ЗД-101", title: "Кран", instruction: "Устранить течь", created_at: "2026-10-21T18:59:59.999Z", state: "accepted" },
    { ...task, id: "c", number: "ЗД-102", title: "Кран", instruction: "Устранить течь", created_at: "2026-10-21T19:00:00Z" },
  ] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  await screen.findByText("ЗД-100", { selector: "button > span" });
  fireEvent.change(screen.getByLabelText("Поиск заданий"), { target: { value: "течь" } });
  fireEvent.change(screen.getByLabelText("Дата создания с"), { target: { value: "2026-10-21" } });
  fireEvent.change(screen.getByLabelText("Дата создания по"), { target: { value: "2026-10-21" } });
  expect(screen.getByText("ЗД-100", { selector: "button > span" })).toBeInTheDocument();
  expect(screen.getByText("ЗД-101", { selector: "button > span" })).toBeInTheDocument();
  expect(screen.queryByText("ЗД-102", { selector: "button > span" })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Состояние задания" }));
  fireEvent.click(await screen.findByText("Принято", { selector: ".field-select-item-option-content" }));
  expect(screen.queryByText("ЗД-100", { selector: "button > span" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Доска" }));
  expect(screen.getByText("ЗД-101")).toBeInTheDocument();
  expect(screen.queryByText("ЗД-100")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Поиск заданий"), { target: { value: "ЗД-101" } });
  expect(screen.getByText("ЗД-101")).toBeInTheDocument();
});

it("состояние и период создания задаются ссылкой из графика главной", async () => {
  window.history.replaceState(null, "", "/tasks?from=2026-10-21&to=2026-10-21&state=accepted");
  try {
    vi.mocked(apiFetch).mockResolvedValue({ items: [
      { ...task, id: "a", number: "ЗД-100", created_at: "2026-10-20T19:00:00Z" },
      { ...task, id: "b", number: "ЗД-101", created_at: "2026-10-21T18:59:59.999Z", state: "accepted" },
      { ...task, id: "c", number: "ЗД-102", created_at: "2026-10-21T19:00:00Z" },
    ] });
    render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
    expect(await screen.findByText("ЗД-101", { selector: "button > span" })).toBeInTheDocument();
    expect(screen.queryByText("ЗД-100", { selector: "button > span" })).not.toBeInTheDocument();
    expect(screen.queryByText("ЗД-102", { selector: "button > span" })).not.toBeInTheDocument();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("исполнитель задаётся ссылкой из графика нагрузки исполнителей", async () => {
  window.history.replaceState(null, "", "/tasks?assignee=worker");
  try {
    vi.mocked(apiFetch).mockResolvedValue({ items: [
      { ...task, id: "a", number: "ЗД-100", assignee_person_id: "worker", assignee_name: "Работник" },
      { ...task, id: "b", number: "ЗД-101", assignee_person_id: "other", assignee_name: "Другой" },
      { ...task, id: "c", number: "ЗД-102", assignee_person_id: null, assignee_name: null },
    ] });
    render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
    expect(await screen.findByText("ЗД-100", { selector: "button > span" })).toBeInTheDocument();
    expect(screen.queryByText("ЗД-101", { selector: "button > span" })).not.toBeInTheDocument();
    expect(screen.queryByText("ЗД-102", { selector: "button > span" })).not.toBeInTheDocument();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("колонка обращения показывает только разрешённую сервером ссылку", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ items: [
    { ...task, linked_request: { id: "r", number: "З-26-42" } },
    { ...task, id: "t2", number: "ЗД-2", request_id: "hidden", linked_request: null },
  ] });
  render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage /></MemoryRouter>);
  expect(await screen.findByText("З-26-42", {selector:"a"})).toHaveAttribute("href", "/requests?request=r");
  fireEvent.click(screen.getByLabelText("Колонки", {selector:"button"}));
  const settings = await screen.findByLabelText("Видимые колонки", {selector:'[role="group"]'});
  const table = screen.getByText("З-26-42", {selector:"a"}).closest("table")!;
  fireEvent.click(within(settings).getByRole("checkbox", {name:"Обращение"}));
  expect(within(table).queryByText("Обращение", {selector:"th, th *"})).not.toBeInTheDocument();
});

it("показывает только последнюю ошибку доставки вверху карточки задания", async () => {
 const card = {...task, delivery_failures: [
  {id:"latest",last_error:"BLOCKED_BY_USER",followup_state:"done"},
  {id:"older",last_error:"DISPATCH_FAILED",followup_state:"pending"},
  {id:"oldest",last_error:"UNKNOWN",followup_state:"pending"},
 ]};
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? {items:[card]} : card);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1", {selector:"button > span"}));
 const instruction = await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
 const notice = screen.getByRole("alert", {name:"Ошибка доставки уведомления"});
 expect(within(screen.getByRole("dialog")).getAllByRole("alert")).toHaveLength(1);
 expect(within(notice).getByText("Бот заблокирован получателем")).toBeInTheDocument();
 expect(within(notice).getByText(/результат записан/)).toBeInTheDocument();
 expect(screen.queryByText("Не удалось подготовить уведомление")).toBeNull();
 expect(screen.queryByText("Доставка не удалась")).toBeNull();
 expect(notice.compareDocumentPosition(instruction) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("не показывает ошибку доставки при пустом списке уведомлений", async () => {
 const card = {...task,delivery_failures:[]};
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? {items:[card]} : card);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1", {selector:"button > span"}));
 await screen.findByText("Проверить герметичность", { selector: ".process-card-description" });
 expect(screen.queryByRole("alert", {name:"Ошибка доставки уведомления"})).toBeNull();
});

it.each(["", "  Нужно выполнить  "])("скрывает пустые разделы задания с инструкцией %j", async instruction => {
 const card = { ...task, instruction, reports: [], state: "in_progress" };
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/documents/obligations?task_id=t") return { items: [] };
   return card;
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 const dialog = within(await screen.findByRole("dialog"));
 await waitFor(() => {
   expect(apiFetch).toHaveBeenCalledWith("/v1/documents/obligations?task_id=t");
   expect(dialog.queryByLabelText("Загрузка комплекта документов")).not.toBeInTheDocument();
 });
 for (const name of ["Инструкция", "Комплект документов", "Отчёты"]) {
   expect(dialog.queryByRole("region", { name })).not.toBeInTheDocument();
 }
 expect(dialog.getByRole("button", { name: "Отправить отчёт" })).toBeInTheDocument();
});

it("показывает предупреждение, если для приёмки требуется акт без обязательства", async () => {
 const card = { ...task, document_required: true };
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/documents/obligations?task_id=t") return { items: [] };
   return card;
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 const documents = within(await screen.findByRole("region", { name: "Комплект документов" }));
 expect(documents.getByText(/Приёмка заблокирована/)).toBeInTheDocument();
 expect(documents.getByRole("link", { name: "Перейти к документам и обязанностям" })).toHaveAttribute("href", "/documents");
 expect(screen.getByRole("region", { name: "Информация о задании" })).toHaveTextContent("Проверить герметичность");
});

it("выполняемое задание можно приостановить, указав причину и следующее действие одним текстом", async () => {
 const card = { ...task, state: "in_progress", can_manage: true };
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? { items: [card] } : card);
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 const process = within(await screen.findByRole("region", { name: "Сейчас по процессу" }));
 const buttons = process.getAllByRole("button");
 expect(buttons.map(button => button.textContent)).toEqual([
   "Отправить отчёт", "Отменить", "Приостановить",
 ]);
 expect(buttons.every(button => button.querySelector('svg[aria-hidden="true"]'))).toBe(true);
 fireEvent.click(process.getByRole("button", { name: "Приостановить" }));
 const editor = within(await screen.findByRole("region", { name: "Приостановить" }));
 expect(editor.queryByLabelText("Следующее действие")).not.toBeInTheDocument();
 const reason = "Нет доступа. Согласовать с жителем время визита.";
 fireEvent.change(editor.getByLabelText("Причина / основание"), { target: { value: reason } });
 fireEvent.change(editor.getByLabelText("Дата следующего действия"), { target: { value: "30.12.2026 15:00" } });
 fireEvent.click(editor.getByRole("button", { name: "Приостановить" }));
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/transitions", expect.objectContaining({
   body: expect.objectContaining({ action: "suspend", reason, next_action: reason, next_action_at: expect.stringMatching(/^2026-12-30T/) }),
 })));
});

it("исполнитель отправляет автору связанного обращения конкретный вопрос с ключом повтора", async () => {
 const card = { ...task, state: "in_progress", can_ask_clarification: true };
 let sent = false;
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/tasks/t/clarifications") {
     sent = true;
     return { requested: true };
   }
   return { ...card, can_ask_clarification: !sent };
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 fireEvent.click(await screen.findByRole("button", { name: "Запросить уточнение" }));
 const form = within(await screen.findByRole("region", { name: "Запросить уточнение" }));
 const submit = form.getByRole("button", { name: "Запросить уточнение" });
 fireEvent.click(submit);
 await waitFor(() => expect(form.getByLabelText("Конкретный вопрос")).toHaveAttribute("aria-invalid", "true"));
 expect(apiFetch).not.toHaveBeenCalledWith("/v1/tasks/t/clarifications", expect.anything());
 fireEvent.change(form.getByLabelText("Конкретный вопрос"), { target: { value: "Когда можно осмотреть кран?" } });
 fireEvent.click(submit);
 await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t/clarifications", {
   method: "POST", body: { question: "Когда можно осмотреть кран?" }, idempotencyKey: expect.any(String),
 }));
 await waitFor(() => expect(screen.queryByRole("button", { name: "Запросить уточнение" })).not.toBeInTheDocument());
});

it("показывает дату и инициатора задания сверху, а объект, срок и ссылку в событии обращения", async () => {
 const description = "Выполнить задачу по обращению З-26-00028 «Просто ничего у меня не работает»";
 const card = {
   ...task, title: "Обращение З-26-00028", request_id: "request",
   linked_request: { id: "request", number: "З-26-00028" },
   instruction: `100/7 к.0, квартира, 4\n\n${description}`,
   created_at: "2026-12-06T18:30:24Z", due_at: "2026-12-06T21:30:00Z",
   acceptance_due_at: "2026-12-07T18:30:00Z", assignee_person_id: "master", assignee_name: "Мастер",
   methodology: { version: 2, author_name: "Мастер", created_at: "2026-12-01T10:00:00Z" },
   log: [{ from_state: null, to_state: "created", actor_name: "Диспетчер", meta: {
     report: { due_at: "2026-12-06T20:30:00Z", assignee_person_id: "master" },
   } }],
 };
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/requests/request") return {
     id: "request", description: "Просто ничего у меня не работает", author_name: "Петров Пётр Петрович",
     created_by: "resident", author_person_id: "resident", open_at: "2026-12-06T18:06:00Z",
     kind: "question", building_id: "building", place_label: "100/7 корпус 0, квартира 4", source: "bot",
   };
   return card;
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 const info = await screen.findByRole("region", { name: "Информация о задании" });
 expect(screen.getByRole("heading", { name: `ЗД-1 — ${description}` })).toBeVisible();
 expect(within(info).getByText(description, { selector: ".process-card-description" })).toBeVisible();
 const requestEvent = (await within(info).findByRole("heading", { name: "Обращение сформировано" })).closest("li")!;
 const reference = within(requestEvent).getByRole("link", { name: "З-26-00028" });
 expect(reference).toHaveAttribute("href", "/requests?request=request");
 const summary = info.querySelector("dl")!;
 expect(Array.from(summary.querySelectorAll("dt"), field => field.textContent)).toEqual(["Дата создания:", "Инициатор:"]);
 expect(summary).toHaveTextContent("Дата создания:06.12.2026, 23:30:24Инициатор:Диспетчер");
 expect(requestEvent).toHaveTextContent("06.12.2026, 23:06 (Алматы)Петров Пётр Петрович: Обращение сформировано");
 expect(within(requestEvent).getByText("Описание обращения:", { selector: "dt" }).nextElementSibling)
   .toHaveTextContent("Просто ничего у меня не работает");
 expect(requestEvent).toHaveTextContent("Объект:100/7 корпус 0, квартира 4");
 expect(requestEvent).toHaveTextContent("Выполнить до:07.12.2026, 02:30 (Алматы)");
 const taskEvent = within(info).getByRole("heading", { name: "Задание сформировано" }).closest("li")!;
 expect(within(taskEvent).getByText("Описание задания:", { selector: "dt" }).nextElementSibling)
   .toHaveTextContent(description);
 expect(taskEvent).toHaveTextContent("Номер задания:ЗД-1");
 expect(within(taskEvent).queryByText("Объект:")).not.toBeInTheDocument();
 expect(taskEvent).toHaveTextContent("Исполнитель:Мастер");
 expect(taskEvent).toHaveTextContent("Выполнить до:07.12.2026, 01:30 (Алматы)");
 expect(info).toHaveTextContent("Методичка, версия 2");
 expect(screen.queryByRole("region", { name: "Информация об обращении" })).not.toBeInTheDocument();
 expect(screen.queryByRole("region", { name: "Инструкция" })).not.toBeInTheDocument();
 const process = screen.getByRole("region", { name: "Сейчас по процессу" });
 expect(process).toHaveTextContent("Исполнитель: Мастер");
 expect(process).not.toHaveTextContent(/Кто действует дальше|Принять до|Выполнить до/);
});

it("показывает обращение и события задания с авторами и материалами соответствующих версий", async () => {
 const opened = "2026-12-06T17:00:00Z";
 const request = {
   id: "request", open_at: opened, description: "Текст обращения", created_by: "resident",
   messages: [{ id: "initial", channel: "resident", author_person_id: "resident", author_name: "Житель", created_at: opened }],
   attachments: [
     { id: "original", filename: "Исходное фото.jpg", mime: "image/jpeg", owner_type: "message", owner_id: "initial", status: "complete", bucket: "resident" },
     { id: "later", filename: "Позднее вложение.pdf", mime: "application/pdf", owner_type: "message", owner_id: "later", status: "complete", bucket: "resident" },
   ],
 };
 const card = {
   ...task, state: "accepted_admin", created_at: "2026-12-06T18:30:24Z",
   linked_request: { id: "request", number: "З-26-00028" },
   reports: [
     { version: 1, result: "Первый результат", created_at: "2026-12-06T19:00:00Z",
       attachments: [{ id: "photo", filename: "Ремонт.jpg", mime: "image/jpeg" }] },
     { version: 2, author_name: "Исполнитель", result: "Исправленный результат", created_at: "2026-12-06T20:00:00Z" },
   ],
   log: [
     { id: 1, from_state: null, to_state: "created", actor_name: "Диспетчер", at: "2026-12-06T18:30:24Z" },
     { id: 2, to_state: "on_review", actor_name: "Исполнитель", at: "2026-12-06T19:00:00Z", meta: { report_version: 1 } },
     { id: 3, to_state: "rework", at: "2026-12-06T19:30:00Z", meta: {
       report_version: 1, expected_result: "Повторить проверку", rework_due_at: "2026-12-06T21:00:00Z",
     } },
     { id: 4, to_state: "in_progress", at: "2026-12-06T19:45:00Z" },
     { id: 5, to_state: "accepted_admin", actor_name: "Председатель", at: "2026-12-06T20:30:00Z", meta: {
       report_version: 2, document_versions: [{ document_id: "act", document_version_id: "accepted" }],
     } },
   ],
 };
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/requests/request") return request;
   if (path === "/v1/documents/act") return { title: "Акт", versions: [
     { id: "accepted", version: 1, attachment_id: "approved-file" },
     { id: "current", version: 2, attachment_id: "new-file" },
   ] };
   return path === "/v1/tasks" ? { items: [card] } : card;
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 const info = within(await screen.findByRole("region", { name: "Информация о задании" }));
 const timeline = within(info.getByRole("region", { name: "Хронология задания" }));
 await timeline.findByRole("heading", { name: "Обращение сформировано" });
 expect(timeline.getAllByRole("heading", { level: 5 }).map(item => item.textContent)).toEqual([
   "Отчёт принят · версия 2", "Отчёт сформирован · версия 2", "Задание отправлено на доработку · версия 1",
   "Отчёт сформирован · версия 1", "Задание сформировано", "Обращение сформировано",
 ]);
 const event = (name: string) => timeline.getByRole("heading", { name }).closest("li")!;
 const initial = event("Обращение сформировано");
 expect(initial).toHaveTextContent("06.12.2026, 22:00 (Алматы)Житель: Обращение сформировано");
 expect(within(initial).getByRole("button", { name: "Открыть фото Исходное фото.jpg" })).toBeVisible();
 expect(timeline.queryByText("Позднее вложение.pdf")).not.toBeInTheDocument();
 expect(event("Задание сформировано")).toHaveTextContent("Диспетчер: Задание сформировано");
 const report = event("Отчёт сформирован · версия 1");
 expect(report).toHaveTextContent("Первый результат");
 expect(within(report).getByRole("button", { name: "Открыть фото Ремонт.jpg" })).toBeVisible();
 const rework = event("Задание отправлено на доработку · версия 1");
 expect(rework).toHaveTextContent("Повторить проверку");
 expect(rework).toHaveTextContent("07.12.2026, 02:00 (Алматы)");
 const started = timeline.getByText(/Выполняется$/, { selector: "li" });
 expect(started).toHaveTextContent("07.12.2026, 00:45 — Выполняется");
 expect(started.querySelector("h5")).toBeNull();
 expect(started.compareDocumentPosition(rework) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(event("Отчёт сформирован · версия 2").compareDocumentPosition(started) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(event("Отчёт сформирован · версия 2")).toHaveTextContent("Исправленный результат");
 const acceptance = event("Отчёт принят · версия 2");
 expect(acceptance).toHaveTextContent("Председатель: Отчёт принят · версия 2");
 expect(await within(acceptance).findByRole("button", { name: "Открыть файл Акт · версия 1" })).toBeVisible();
 expect(timeline.queryByText("Акт · версия 2")).not.toBeInTheDocument();
});

it("показывает переписку после хронологии и отправляет во внутренний канал", async () => {
 const card = { ...task, request_id: "request", linked_request: { id: "request", number: "З-26-00028" } };
 const messages = [
   { id: "resident", channel: "resident", author_name: "Житель", text: "Вопрос по работе" },
   { id: "internal", channel: "internal", author_name: "Сотрудник", text: "Служебный комментарий" },
 ];
 vi.mocked(apiFetch).mockImplementation(async (path, options) => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/tasks/t") return card;
   if (path === "/v1/requests/request") return { id: "request", can_manage: true, can_comment: true, messages, attachments: [] };
   if (path === "/v1/requests/request/messages") {
     const body = options?.body as { channel: string; text: string };
     messages.push({ id: "new", channel: body.channel, text: body.text, author_name: "Сотрудник" });
   }
   return { items: [] };
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 await screen.findByText("Вопрос по работе");
 const thread = screen.getByRole("region", { name: "Переписка" });
 const timeline = screen.getByRole("region", { name: "Хронология задания" });
 expect(timeline.compareDocumentPosition(thread) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.queryByRole("region", { name: "История задания" })).not.toBeInTheDocument();
 fireEvent.click(within(thread).getByRole("tab", { name: "Внутреннее" }));
 expect(within(thread).getByText("Служебный комментарий")).toBeVisible();
 expect(within(thread).queryByText("Вопрос по работе")).not.toBeInTheDocument();
 fireEvent.change(within(thread).getByLabelText("Текст сообщения"), { target: { value: "Проверили материалы" } });
 fireEvent.click(within(thread).getByRole("button", { name: "Отправить" }));
 const latest = await within(thread).findByText("Проверили материалы");
 expect(within(thread).getAllByRole("listitem")[0]).toContainElement(latest);
 expect(apiFetch).toHaveBeenCalledWith("/v1/requests/request/messages", expect.objectContaining({
   method: "POST", body: { text: "Проверили материалы", channel: "internal", attachments: [] },
 }));
});

it.each([false, true])("скрывает переписку без доступа к обращению (ссылка: %s)", async linked => {
 const card = { ...task, request_id: "request", linked_request: linked ? { id: "request", number: "З-26-00028" } : null };
 vi.mocked(apiFetch).mockImplementation(async path => {
   if (path === "/v1/tasks") return { items: [card] };
   if (path === "/v1/tasks/t") return card;
   if (path === "/v1/requests/request") throw new ApiClientError("FORBIDDEN", "Нет доступа", 403);
   return { items: [] };
 });
 render(<MemoryRouter><TasksPage /></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "ЗД-1" }));
 await screen.findByRole("region", { name: "Хронология задания" });
 await waitFor(() => {
   expect(screen.queryByRole("region", { name: "Переписка" })).not.toBeInTheDocument();
   expect(screen.queryByRole("region", { name: "Информация об обращении" })).not.toBeInTheDocument();
   const info = within(screen.getByRole("region", { name: "Информация о задании" }));
   expect(info.getByText("Инициатор:")).toBeInTheDocument();
   expect(info.queryByRole("heading", { name: "Обращение сформировано" })).not.toBeInTheDocument();
   expect(info.queryByRole("link", { name: "З-26-00028" })).not.toBeInTheDocument();
 });
 expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/v1/requests/request")).toHaveLength(linked ? 1 : 0);
});

it("показывает материалы и действия проверки только в событии текущего отчёта", async () => {
 const card = {...task,state:"on_review",can_execute:false,can_manage:true,can_approve:true,reports:[
   {version:1,performed_work:"Первый отчёт",result:"Требовал исправлений",evidence:[]},
   {version:2,performed_work:"Проверено",performed_at:"2026-12-06T20:30:00Z",result:"Течь устранена",
     limitations:"Нужен повторный осмотр", evidence:[{requirementId:"Фото стыка", missingReason:"Камера недоступна"}]},
 ]};
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? {items:[card]} : card);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 const timeline = within(await screen.findByRole("region", { name: "Хронология задания" }));
 const report = timeline.getByRole("heading", { name: "Отчёт сформирован · версия 2" }).closest("li")!;
 const previous = timeline.getByRole("heading", { name: "Отчёт сформирован · версия 1" }).closest("li")!;
 expect(screen.queryByRole("region",{name:"Отчёты"})).not.toBeInTheDocument();
 expect(previous).toHaveTextContent("Первый отчёт");
 expect(within(previous).queryByRole("button",{name:"Принять результат"})).toBeNull();
 expect(report).toHaveAttribute("id", "task-reports");
 expect(report).toHaveTextContent("Работа выполнена:07.12.2026, 01:30 (Алматы)");
 expect(report).toHaveTextContent("Ограничения: Нужен повторный осмотр");
 expect(report).toHaveTextContent("Фото стыкаКамера недоступна");
 expect(screen.getByRole("link", { name: "Перейти к отчёту" })).toHaveAttribute("href", "#task-reports");
 expect(within(report).getByRole("button",{name:"Принять результат"})).toHaveAttribute("data-variant", "default");
 expect(within(report).getByRole("button",{name:"Отменить"})).toBeVisible();
 expect(within(report).queryByRole("button",{name:"Снять назначение"})).toBeNull();
 expect(screen.getByRole("region",{name:"Сейчас по процессу"})).toHaveTextContent("Нужно проверить отчёт");
 expect(screen.queryByRole("region", { name: "История задания" })).not.toBeInTheDocument();
});

it("управляющему показывает ожидание принятия без действия вместо исполнителя", async () => {
 const card={...task,can_execute:false,can_manage:true,assignee_name:"Мастер"};
 vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks" ? {items:[card]} : card);
 render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><TasksPage/></MemoryRouter>);
 fireEvent.click(await screen.findByText("ЗД-1",{selector:"button > span"}));
 const process=await screen.findByRole("region",{name:"Сейчас по процессу"});
 expect(process).toHaveTextContent("Ожидаем принятия задания");
 expect(within(process).queryByRole("button",{name:"Принять"})).toBeNull();
 expect(within(process).queryByRole("button",{name:"Другие действия"})).toBeNull();
 expect(within(process).getByRole("button",{name:"Отменить"})).toBeVisible();
});

function HistoryBack() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>Назад в истории</button>; }
it("карточка-страница задания восстанавливается кнопкой браузера Назад", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path === "/v1/tasks/t" ? task : { items: path === "/v1/tasks" ? [task] : [] });
  render(<MemoryRouter initialEntries={["/tasks?task=t&entity_page=1"]}><HistoryBack /><TasksPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "К списку" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "К списку" })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Назад в истории" }));
  expect(await screen.findByRole("button", { name: "К списку" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("создаёт задание по инструкции и скрывает дополнительные поля", async () => {
  roleHarness.roles = ["chairman"];
  let resolveAssignees!: (value: { items: { id: string; full_name: string }[] }) => void;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/v1/requests") {
      return { items: [{ id: "r", number: "ОБ-12", description: "Протечка", state: "new", can_manage: true }] };
    }
    if (path === "/v1/requests/r/task-assignees") return new Promise(resolve => { resolveAssignees = resolve; });
    if (path === "/v1/tasks" && options?.method === "POST") return task;
    if (path === "/v1/tasks/t") return task;
    return { items: [] };
  });
  render(<MemoryRouter><TasksPage /></MemoryRouter>);

  fireEvent.click(screen.getByRole("button", { name: "Создать задание" }));
  const form = within(await screen.findByRole("dialog", { name: "Новое задание" }));
  for (const hidden of [
    "Объём работы",
    "Доказательства по чек-листу",
    "Добавить доказательство",
    "Перед началом согласовать доступ",
    "Для результата требуется акт",
    "Обязательно для результата обращения",
  ]) {
    expect(form.queryByText(hidden, { exact: true })).not.toBeInTheDocument();
  }

  const assignee = form.getByRole("combobox", { name: "Исполнитель" });
  expect(form.getByText("Сначала выберите обращение или общую работу")).toBeInTheDocument();
  expect(assignee).toBeDisabled();
  expect(apiFetch).not.toHaveBeenCalledWith(expect.stringMatching(/task-assignees$/));

  fireEvent.mouseDown(form.getByRole("combobox", { name: "Обращение" }));
  fireEvent.click(await screen.findByText("ОБ-12 — Протечка"));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/requests/r/task-assignees"));
  expect(assignee).toBeDisabled();
  expect(form.queryByText("Нет подходящих действующих сотрудников")).not.toBeInTheDocument();
  await act(async () => resolveAssignees({ items: [{ id: "worker", full_name: "Ирина Краснова" }] }));
  expect(assignee).toBeEnabled();
  fireEvent.mouseDown(assignee);
  fireEvent.click(await screen.findByText("Ирина Краснова"));
  fireEvent.change(form.getByLabelText("Инструкция"), { target: { value: "  Проверить стояк\nОсмотреть соединения" } });
  fireEvent.click(form.getByRole("button", { name: "2 часа" }));
  fireEvent.click(form.getByRole("button", { name: /^Создать$/ }));

  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/tasks", expect.objectContaining({
    method: "POST",
    body: {
      request_id: "r",
      assignee_person_id: "worker",
      title: "Проверить стояк",
      instruction: "  Проверить стояк\nОсмотреть соединения",
      due_at: expect.any(String),
      is_required: true,
    },
  })));
});
