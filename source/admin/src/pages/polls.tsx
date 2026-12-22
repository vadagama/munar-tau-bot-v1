import { mergeRowBatch, readRowWindow } from "@munar/client/row-window";
import { Alert, Empty, Space, LoadingPlaceholder, Tag, Typography } from "../display-ui";
import { ListFilter } from "lucide-react";
import { useEffect,useRef,useState } from "react";
import { toast } from "sonner";
import { Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { PageLayout } from "../components/page-layout";
import { ConfigurableTable } from "../components/configurable-table";
import { apiFetch } from "@munar/client/api";
import { useCabinetIdentity } from "../lib/identity";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { CardDrawer } from "./card-drawer";
import { PollDetails } from "./poll-details";
import { PollResults } from "./poll-results";
import { PollDraftEditor } from "./poll-draft-editor";
import { PollTransitionEditor } from "./poll-transition-editor";
import { pollDate,pollStates,type PollListItem,type PollView } from "./poll-types";
const failure=(e:unknown)=>e instanceof Error?e.message:"Не удалось загрузить опросы";

function PollReminderButton({id,version}:{id:string;version:number}){
  const key=useRef<string|null>(null);
  const pending=useRef(false);
  const [sending,setSending]=useState(false);
  async function send(){
    if(pending.current)return;
    pending.current=true;
    key.current??=crypto.randomUUID();
    setSending(true);
    try{
      const {queued}=await apiFetch<{queued:boolean}>(`/v1/polls/${id}/reminders`,{
        method:"POST",idempotencyKey:key.current,body:{expected_version:version},
      });
      key.current=null;
      if(queued)toast.success("Повторная отправка поставлена в очередь");
      else toast.info("Нет получателей для повторной отправки");
    }catch(error){
      toast.error(error instanceof Error?error.message:"Не удалось отправить напоминание");
    }finally{
      pending.current=false;
      setSending(false);
    }
  }
  return <Button title="Отправить опрос тем, кто ещё не ответил" loading={sending} onClick={()=>void send()}>Отправить</Button>;
}

export function PollsPage(){
  const {identity,roles}=useCabinetIdentity(),manager=roles.some(role=>["chairman","administrator","deputy"].includes(role));
  const identityKey=`${identity?.me?.person?.id??identity?.id??""}:${identity?.me?.emulation?.session_id??""}:${[...roles].sort().join(",")}:${JSON.stringify(identity?.me?.assignments??[])}`;
  const [rows,setRows]=useState<PollListItem[]>([]),[nextOffset,setNextOffset]=useState<number | null>(null),[state,setState]=useState<string|undefined>();
  const [loading,setLoading]=useState(false),[error,setError]=useState<string|null>(null),[card,setCard]=useState<PollView|null>(null),[selectedId,setSelectedId]=useState<string|null>(null);
  const [drawer,setDrawer]=useState(false),[cardLoading,setCardLoading]=useState(false),[cardError,setCardError]=useState<string|null>(null),[action,setAction]=useState<"create"|"edit"|"open"|"cancel"|null>(null);
  const listGeneration=useRef(0),cardGeneration=useRef(0);
  async function load(offset = 0, count = 1) {
   const g = ++listGeneration.current;
   setLoading(true);
   setError(null);
   try {
     const result = await readRowWindow(offset, count,
       start => apiFetch<{items:PollListItem[];has_more:boolean}>("/v1/polls",{query:{offset:String(start),limit:"20",state}}),
       page => page.items, (page, start) => page.has_more ? start + page.items.length : null,
       () => g === listGeneration.current);
     if (g !== listGeneration.current) return;
     setRows(previous => mergeRowBatch(offset ? previous : [], result.rows));
     setNextOffset(result.next);
   } catch (e) {
     if (g === listGeneration.current) setError(failure(e));
   } finally {
     if (g === listGeneration.current) setLoading(false);
   }
 }
  function close(){cardGeneration.current++;setDrawer(false);setCard(null);setSelectedId(null);setAction(null);setCardLoading(false);setCardError(null);}
  async function open(id:string){
    const g=++cardGeneration.current;setSelectedId(id);setDrawer(true);setAction(null);setCard(null);setCardError(null);setCardLoading(true);
    try{const next=await apiFetch<PollView>(`/v1/polls/${id}`);if(g===cardGeneration.current)setCard(next);}
    catch(e){if(g===cardGeneration.current)setCardError(failure(e));}
    finally{if(g===cardGeneration.current)setCardLoading(false);}
  }
  function create(){cardGeneration.current++;setSelectedId(null);setCard(null);setCardLoading(false);setCardError(null);setAction("create");setDrawer(true);}
  useEffect(()=>{listGeneration.current++;close();setRows([]);return()=>{listGeneration.current++;cardGeneration.current++;};},[identityKey]);
  useEffect(()=>{setRows([]);setNextOffset(null);void load();return()=>{listGeneration.current++;};},[identityKey,state]);
  usePageRefresh(async()=>{const g=cardGeneration.current;await load(0, rows.length);if(g===cardGeneration.current&&selectedId&&!action)await open(selectedId);},()=>!loading&&!action&&!cardLoading);
  function beginAction(next:"edit"|"open"|"cancel"){cardGeneration.current++;setAction(next);}
  function saved(id:string){void open(id);void load();}
  return <PageLayout title="Опросы" actions={<Space wrap>
    {manager&&<Button type="primary" onClick={create}>Новый опрос</Button>}

  </Space>} filters={<Select prefix={<ListFilter aria-hidden />} aria-label="Состояние опроса" allowClear placeholder="Все состояния" value={state}
    options={Object.entries(pollStates).map(([value,label])=>({value,label}))} onChange={value=>{setState(value);}}/>}>

    {error&&<Alert role="alert" type="error" showIcon message={error}/>}
    {!loading&&!error&&!rows.length?<Empty description="Опросов пока нет"/>:<ConfigurableTable onMobileRowClick={row => void open(row.id)} rowKey="id" loading={loading} dataSource={rows} onLoadMore={nextOffset !== null && !drawer ? () => void load(nextOffset) : undefined} loadMoreFailed={!!error} mobileRender={row => <div className="mobile-summary"><Button type="link" onClick={() => void open(row.id)}>{row.question}</Button><div><Tag>{pollStates[row.state]}</Tag></div><div>Количество ответов: {row.answer_count ?? "—"}</div>
        <div>Автор опроса: {row.author_name || "—"}</div>
        <div>Время публикации, Алматы: {pollDate(row.opened_at)}</div>
        <Typography.Text type="secondary">Окончание, Алматы: {pollDate(row.closes_at)}</Typography.Text></div>} scroll={{x:900}} columns={[
      {key:"question",title:"Вопрос",dataIndex:"question",render:(_value:string,row:PollListItem)=><Button type="link" onClick={()=>void open(row.id)}>{row.question}</Button>},
      {key:"state",title:"Состояние",dataIndex:"state",render:(value:PollView["state"])=><Tag>{pollStates[value]}</Tag>},
      {key:"answer_count",title:"Количество ответов",dataIndex:"answer_count",render:(count?:number|null)=>count ?? "—"},
      {key:"author_name",title:"Автор опроса",dataIndex:"author_name",render:(name?:string)=>name || "—"},
      {key:"opened_at",title:"Время публикации, Алматы",dataIndex:"opened_at",render:pollDate},
      {key:"closes_at",title:"Окончание, Алматы",dataIndex:"closes_at",render:pollDate},
    ]}/>}

    <CardDrawer open={drawer} title="Информационный опрос" onClose={close}>
      {cardLoading&&<LoadingPlaceholder label="Загрузка карточки опроса"/>}
      {cardError&&<Alert role="alert" type="error" showIcon message={cardError} action={selectedId?<Button onClick={()=>void open(selectedId)}>Повторить загрузку карточки</Button>:undefined}/>}
      {card&&<>
        <PollDetails poll={card}/>
        {card.state==="open"&&card.deadline_passed&&<Alert type="info" showIcon message="Срок ответов истёк. Итоги формируются автоматически."/>}
        {card.state==="draft"&&card.deadline_passed&&<Alert type="warning" showIcon message="Срок прошёл. Измените черновик перед открытием."/>}
        <Space wrap>
          {card.can_manage&&card.state==="draft"&&<><Button onClick={()=>beginAction("edit")}>Изменить черновик</Button><Button type="primary" disabled={card.deadline_passed} onClick={()=>beginAction("open")}>Открыть опрос</Button></>}
          {card.can_manage&&card.state==="open"&&!card.deadline_passed&&<>
            <PollReminderButton key={`${identityKey}:${card.id}:${card.version}`} id={card.id} version={card.version}/>
            <Button danger onClick={()=>beginAction("cancel")}>Отменить опрос</Button>
          </>}
        </Space>
        {card.state==="canceled"?<Alert type="info" showIcon message="Результаты отменённого опроса недоступны"/>:card.can_results&&<PollResults key={`${card.id}:${card.version}`} poll={card}/>}
      </>}
      {(action==="create"||action==="edit")&&<PollDraftEditor key={`${identityKey}:${action}:${card?.id??"new"}`} poll={action==="edit"?card:null} onCancel={()=>action==="create"?close():setAction(null)} onSaved={saved}/>}
      {card&&(action==="open"||action==="cancel")&&<PollTransitionEditor key={`${identityKey}:${card.id}:${action}`} poll={card} action={action} onCancel={()=>setAction(null)} onSaved={saved}/>}
    </CardDrawer>
  </PageLayout>;
}
