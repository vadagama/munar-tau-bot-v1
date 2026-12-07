import { sortBuildingOptions } from "../lib/building-options";
import { mergeRowBatch, readRowWindow } from "../lib/row-window";
import { Alert, Empty, Space, Typography } from "../display-ui";
import { FilterDate } from "../components/filter-date";
import { ListFilter, Timer } from "lucide-react";
import { useEffect,useRef,useState } from "react";
import { Tabs } from "../interactive-ui";
import { CalendarInput, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { RowActionButton } from "../components/row-action-button";
import { PageLayout } from "../components/page-layout";
import { ConfigurableTable } from "../components/configurable-table";
import { DetailSection } from "../components/detail-section";
import { apiFetch } from "../lib/api";
import { useCabinetIdentity } from "../lib/identity";
import { usePageRefresh } from "../lib/use-page-refresh";
import { ReportSummary } from "./report-summary";
import { ReportExports } from "./report-exports";
import { reportTitles,reportStates,reportNumber,type ReportKind,type ReportView,type ReportRow } from "./report-types";
function monthPeriod(){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));const next=new Date(Date.UTC(Number(p.year),Number(p.month),1)).toISOString().slice(0,10);return {from:`${p.year}-${p.month}-01`,to:next};}
export function ReportsPage(){const {identity,roles}=useCabinetIdentity(),key=`${identity?.me?.profile.id??identity?.id??""}:${identity?.me?.emulation?.session_id??""}:${JSON.stringify(identity?.me?.assignments??[])}:${[...roles].sort().join(",")}`;
 const manager=roles.some(r=>["chairman","administrator","deputy"].includes(r)),kinds:ReportKind[]=[...(manager?["requests" as const]:[]),...(roles.length?["tasks" as const]:[]),...(manager||roles.includes("duty")?["incidents" as const]:[]),...(manager||roles.includes("finance")?["payments" as const]:[])];
 return <ReportPanel key={key} kinds={kinds} exportAllowed={roles.some(r=>["chairman","administrator"].includes(r))} configure={roles.includes("chairman")&&!identity?.me?.emulation}/>;
}
function ReportPanel({kinds,exportAllowed,configure}:{kinds:ReportKind[];exportAllowed:boolean;configure:boolean}){
 const [kind,setKind]=useState<ReportKind>(kinds[0]??"tasks"),[dates,setDates]=useState(monthPeriod),[buildings,setBuildings]=useState<string[]>([]),[assignee,setAssignee]=useState<string|undefined>(),[state,setState]=useState<string|undefined>();
 const [data,setData]=useState<ReportView|null>(null),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false),generation=useRef(0),[expanded,setExpanded]=useState<ReportRow|null>(null);
 const [nextOffset, setNextOffset] = useState<number | null>(null);
 const query={...dates,building_ids:buildings.length?buildings.join(","):undefined,assignee_id:assignee,state,limit:"50"};
 const fingerprint=JSON.stringify({kind,...query});
 async function load(offset = 0, count = 1) {
   if (!kinds.length) return;
   const g = ++generation.current;
   setBusy(true);
   setError(null);
   if (!offset) setExpanded(null);
   try {
     const result = await readRowWindow(offset, count,
       start => apiFetch<ReportView>(`/v1/reports/${kind}`, { query: { ...query, offset: String(start) } }),
       page => page.items ?? [], (page, start) => page.has_more ? start + page.items.length : null,
       () => g === generation.current);
     if (g !== generation.current) return;
     setNextOffset(result.next);
     setData(previous => ({ ...result.page, items: mergeRowBatch(offset ? previous?.items ?? [] : [], result.rows) }));
   } catch (e) {
     if (g === generation.current) {
       if (!offset) setData(null);
       setError(e instanceof Error ? e.message : "Отчёт недоступен");
     }
   } finally {
     if (g === generation.current) setBusy(false);
   }
 }
 useEffect(()=>{setData(null);void load();return()=>{generation.current++;};},[fingerprint]);
 usePageRefresh(() => load(0, data?.items.length), !busy);
 function switchKind(next:string){setData(null);setKind(next as ReportKind);setState(undefined);setAssignee(undefined);setBuildings([]);}
 const labels=data?.filter_options?.buildings??[];
 const states=kind==="requests"?["new","reviewing","need_clarification","in_work","on_hold","awaiting_confirmation","rework","closed","canceled","rejected"]:kind==="tasks"?["created","awaiting_acceptance","accepted","in_progress","suspended","on_review","rework","accepted_admin","canceled"]:["signal_check","confirmed","not_confirmed","mitigation","recovery_check","completed"];
 const href=(row:ReportRow)=>kind==="requests"?`/requests?request=${encodeURIComponent(String(row.id))}`:kind==="tasks"?`/tasks?task=${encodeURIComponent(String(row.id))}`:`/incidents?incident=${encodeURIComponent(String(row.id))}`;
 return <PageLayout title="Отчётность" filters={!!kinds.length&&<Space wrap>
 <FilterDate label="От (включительно)" aria-label="Начало периода" value={dates.from} onChange={from=>setDates({...dates,from})}/>
 <FilterDate label="До (исключительно)" aria-label="Конец периода" value={dates.to} onChange={to=>setDates({...dates,to})}/>
 <Select prefix={<ListFilter aria-hidden />} aria-label="Дома отчёта" mode="multiple" allowClear placeholder="Все доступные дома" style={{minWidth:200}} value={buildings} options={sortBuildingOptions(labels.map(b => ({ value: b.id, label: b.label })))} onChange={v=>{setBuildings(v);}}/>
 <Select prefix={<ListFilter aria-hidden />} aria-label="Исполнитель отчёта" allowClear placeholder="Все доступные исполнители" style={{minWidth:210}} value={assignee} options={data?.filter_options?.assignees.map(a=>({value:a.id,label:a.name}))??[]} onChange={v=>{setAssignee(v);}}/>
 {kind!=="payments"&&<Select prefix={<ListFilter aria-hidden />} aria-label="Состояние отчёта" allowClear placeholder="Все состояния" style={{minWidth:190}} value={state} options={states.map(value=>({value,label:reportStates[value]}))} onChange={v=>{setState(v);}}/>}</Space>}>
 {!kinds.length?<Alert type="info" message="Отчёты доступны сотрудникам ОСИ"/>:<>
 <Tabs activeKey={kind} onChange={switchKind} items={kinds.map(key=>({key,label:reportTitles[key]}))}/>
 {error&&<Alert role="alert" type="error" message={error}/>}
 {data&&(data.available?<>
 <ReportSummary report={data}/>
 <Typography.Paragraph>Объектов в выборке: {data.total}</Typography.Paragraph>
 {!data.items.length?<Empty description="Объектов за выбранный период нет"/>:<ConfigurableTable storageKey={`reports-${kind}`} onMobileRowClick={row => { window.location.href = href(row); }} rowKey="id" loading={busy} dataSource={data.items} onLoadMore={nextOffset !== null ? () => void load(nextOffset) : undefined} loadMoreFailed={!!error} scroll={{x:760}} columns={[
 {key:"number",title:"Номер",render:(_v:unknown,r:ReportRow)=><a href={href(r)}>{String(r.number)}</a>},
 {key:"title",title:kind==="requests"?"Категория":"Название",render:(_v:unknown,r:ReportRow)=>String(r.title??r.category??"Нет данных")},
 {key:"state",title:"Состояние",render:(_v:unknown,r:ReportRow)=>reportStates[String(r.state)]??"Нет данных"},
 {key:"time",title:"Календарные минуты",render:(_v:unknown,r:ReportRow)=>reportNumber(r.calendar_minutes)},
 {key:"detail",title:"Расчёт",rowActions:true,render:(_v:unknown,r:ReportRow)=><RowActionButton label={`Длительности ${String(r.number)}`} icon={Timer} onClick={()=>setExpanded(r)} />},
 ]}/>}

 {expanded&&<DetailSection title={`Длительности ${String(expanded.number)}`}><Typography.Paragraph>Календарные минуты: {reportNumber(expanded.calendar_minutes)}. Первый ответ: календарные {reportNumber(expanded.first_response_calendar_minutes)}, рабочие {reportNumber(expanded.first_response_working_minutes)}.</Typography.Paragraph>
 {Array.isArray(expanded.cycles)&&expanded.cycles.map((c,i)=><Typography.Paragraph key={i}>Цикл {c.number??i+1}: календарные {reportNumber(c.calendar_minutes)} мин, ожидание автора {reportNumber(c.waiting_minutes)} мин · {c.ended?"завершён":"продолжается"}</Typography.Paragraph>)}{Array.isArray(expanded.working_by_timer)&&expanded.working_by_timer.map((t,i)=><Typography.Paragraph key={i}>Рабочие минуты: {reportNumber(t.minutes)}{t.baseline?" · неполная история":""}</Typography.Paragraph>)}<Button onClick={()=>setExpanded(null)}>Скрыть длительности</Button></DetailSection>}
 </>:<Alert type="info" message="Финансовый источник VS-6 пока недоступен; показатели не рассчитываются"/>)}
 {exportAllowed&&<ReportExports kind={kind} filters={query} disabled={busy||!data?.available}/>}
 {configure&&kind==="requests"&&<ReportLaunch onSaved={load}/>}
 </>}
 </PageLayout>;
}
function ReportLaunch({onSaved}:{onSaved:()=>Promise<void>}){const saved=useRef(onSaved);saved.current=onSaved;const [date,setDate]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false),generation=useRef(0),intent=useRef({fingerprint:"",key:crypto.randomUUID()});useEffect(()=>()=>{generation.current++;},[]);
 async function save(){const body={launched_on:date,reason},f=JSON.stringify(body);if(f!==intent.current.fingerprint)intent.current={fingerprint:f,key:crypto.randomUUID()};const g=++generation.current;setBusy(true);setError(null);try{await apiFetch("/v1/reports/launch",{method:"POST",body,idempotencyKey:intent.current.key});if(g===generation.current){setReason("");intent.current.fingerprint="";await saved.current();}}catch(e){if(g===generation.current)setError(e instanceof Error?e.message:"Дата не сохранена");}finally{if(g===generation.current)setBusy(false);}}
 return <DetailSection title="Дата запуска KPI"><Space wrap><CalendarInput aria-label="Дата запуска KPI" value={date} onChange={setDate}/><Input aria-label="Причина настройки KPI" placeholder="Причина" value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/><Button disabled={busy||!date||!reason.trim()} onClick={()=>void save()}>Сохранить дату запуска</Button></Space>{error&&<Alert role="alert" type="error" message={error}/>}</DetailSection>;}
