import { expect,it } from "vitest";
import Workbook from "exceljs/lib/doc/workbook.js";
import { reportWorkbook,exportPermissionSnapshot,checkExportScope,exportResourcesAllowed,type ReportExportJob } from "./export.ts";
import type { DbExecutor } from "../../db/client.ts";
import { makeTestActor,B1,B2 } from "../../testing/actors.ts";
it("Excel содержит только разрешённые колонки, похожий на формулу текст не исполняется",async()=>{
 const bytes=await reportWorkbook("tasks",[{id:"private-id",number:"ЗД-1",title:"=HYPERLINK(\"evil\")",state:"in_progress",assignee_name:"+Имя",due_at:"2026-10-23T10:00:00Z",phone:"+7000000000",instruction:"SECRET",attachments:["hidden"],calendar_minutes:90}],{from:"2026-10-01T00:00:00Z",to:"2026-11-01T00:00:00Z",as_of:"2026-10-24T00:00:00Z"});
 const workbook=new Workbook();await workbook.xlsx.load(bytes as never);const sheet=workbook.getWorksheet("Отчёт")!;expect(sheet.getRow(1).values).toContain("Номер");
 const all=JSON.stringify(sheet.getSheetValues());expect(all).toContain("HYPERLINK");expect(all).not.toMatch(/SECRET|7000000000|private-id|hidden/);
 sheet.eachRow(row=>row.eachCell(cell=>{expect(cell.type).not.toBe(6);expect(cell.value).not.toHaveProperty("formula");}));expect(sheet.getCell(2,2).value).toBe("'=HYPERLINK(\"evil\")");
});
it("потеря части исходной области запрещает весь экспорт; расширение прав не расширяет снимок",()=>{
 const original=makeTestActor("administrator",[B1,B2]),snapshot=exportPermissionSnapshot(original);
 expect(()=>checkExportScope(makeTestActor("administrator",[B1]),snapshot)).toThrow();const current=makeTestActor("chairman",[]),bounded=checkExportScope(current,snapshot);expect(bounded.assignments.some(a=>a.role==="chairman")).toBe(false);expect(bounded.assignments[0]!.scopeBuildingIds).toEqual([B1,B2]);
});
it("председатель после снижения до администратора не получает прежний полный файл",()=>{
 expect(()=>checkExportScope(makeTestActor("administrator",[B1]),exportPermissionSnapshot(makeTestActor("chairman",[])))).toThrow();
});

it("Excel по заявкам содержит вид, состояние и срок реакции без содержимого заявки", async () => {
 const bytes=await reportWorkbook("applications", [{
  number:"ЗА-1",kind:"entrance_pass",state:"new",assignee_name:"Исполнитель",
  submitted_at:"2026-10-23T10:00:00Z",reaction_due_at:"2026-10-23T11:00:00Z",applicant_comment:"PRIVATE_NOTE",
 }],{from:"2026-10-01",to:"2026-11-01",as_of:"2026-10-24T00:00:00Z"});
 const workbook=new Workbook();
 await workbook.xlsx.load(bytes as never);
 const sheet=workbook.getWorksheet("Отчёт")!;
 expect(sheet.getRow(2).values).toEqual([, "ЗА-1", "Пропуск в подъезд", "Новая", "Исполнитель", "23.10.2026 15:00", "23.10.2026 16:00"]);
 expect(JSON.stringify(sheet.getSheetValues())).not.toContain("PRIVATE_NOTE");
});

it("Excel по обращениям показывает исполнителей связанных заданий", async () => {
 const bytes=await reportWorkbook("requests",[{number:"ОБ-104",assignee_name:"Дежурный, Техник"}],
  {from:"2026-10-01",to:"2026-11-01",as_of:"2026-10-24T00:00:00Z"});
 const workbook=new Workbook();
 await workbook.xlsx.load(bytes as never);
 const sheet=workbook.getWorksheet("Отчёт")!;
 const headers=sheet.getRow(1).values;
 const column=Array.isArray(headers)?headers.indexOf("Исполнитель"):-1;
 expect(column).toBeGreaterThan(0);
 expect(sheet.getCell(2,column).value).toBe("Дежурный, Техник");
});

it("при скачивании Excel повторно проверяется область доступа к каждой заявке", async () => {
 const id=crypto.randomUUID();
 const exec: DbExecutor = {
  query: async <T>() => [{id,state:"new",building_id:B1,assigned_person_id:null,is_test:false}] as T[],
 };
 const job={kind:"applications",object_ids:[id]} as ReportExportJob;
 await expect(exportResourcesAllowed(exec,makeTestActor("administrator",[B1]),job)).resolves.toBeUndefined();
 await expect(exportResourcesAllowed(exec,makeTestActor("administrator",[B2]),job)).rejects.toMatchObject({code:"FORBIDDEN"});
});

it("доступ к выгрузке заявки на общий шлагбаум совпадает с реестром", async () => {
 const id=crypto.randomUUID();
 const exec: DbExecutor = {
  query: async <T>() => [{id,kind:"gate_opening",state:"new",building_id:null,assigned_person_id:null,is_test:false}] as T[],
 };
 const job={kind:"applications",object_ids:[id]} as ReportExportJob;
 await expect(exportResourcesAllowed(exec,makeTestActor("administrator",[B1]),job)).resolves.toBeUndefined();
 await expect(exportResourcesAllowed(exec,makeTestActor("executor",[B1]),job)).rejects.toMatchObject({code:"FORBIDDEN"});
});

it("экспорт заявок сохраняет область собственных назначений по совмещаемой роли", () => {
 const administrator=makeTestActor("administrator",[B1]);
 const duty=makeTestActor("duty",[B2]);
 const actor={...administrator,assignments:[...administrator.assignments,...duty.assignments]};
 const snapshot=exportPermissionSnapshot(actor,"applications");
 expect(snapshot.roles).toContainEqual({role:"duty",building_ids:[B2]});
 expect(checkExportScope(actor,snapshot).assignments).toHaveLength(2);
 expect(()=>checkExportScope(administrator,snapshot)).toThrow();
});
