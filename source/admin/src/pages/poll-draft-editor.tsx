import { loadAudienceBuildings, sortBuildingOptions, type AudienceBuilding } from "../lib/building-options";
import { LEGACY_CONSTRUCTION_PHASES, loadConstructionPhaseCatalog } from "../lib/construction-phases";
import { Alert, Space, LoadingPlaceholder, Typography } from "../display-ui";
import { Trash2 } from "lucide-react";
import { useEffect,useRef,useState } from "react";
import { Form, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { BuildingAudiencePresets } from "../components/building-audience-presets";
import { DeadlineDatePicker } from "../components/deadline-input";
import { apiFetch } from "@munar/client/api";
import { ActionPanel } from "./action-panel";
import { PollDetails } from "./poll-details";
import { isVersionConflict } from "./version-conflict";
import { newPollOption,pollDraftBody,pollEditorValues } from "./poll-values";
import type { PollBase,PollView } from "./poll-types";
export function PollDraftEditor({poll,onCancel,onSaved}:{poll:PollView|null;onCancel:()=>void;onSaved:(id:string)=>void}){
  const [form]=Form.useForm(),[buildings,setBuildings]=useState<AudienceBuilding[]>([]),[ready,setReady]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
  const [phases,setPhases]=useState<typeof LEGACY_CONSTRUCTION_PHASES>([]);
  const [phaseLoadFailed,setPhaseLoadFailed]=useState(false);
  const [version,setVersion]=useState(poll?.version),[conflict,setConflict]=useState(false),[blocked,setBlocked]=useState(false),[fresh,setFresh]=useState<PollView|null>(null),[error,setError]=useState<string|null>(null);
  const generation=useRef(0),key=useRef(crypto.randomUUID()),intent=useRef("");
  const initial=useRef(poll?pollEditorValues(poll):{options:[newPollOption(),newPollOption()]});
  async function load(){
    const g=++generation.current;setLoading(true);setReady(false);setError(null);
    try{
      const [result,catalog]=await Promise.allSettled([
        loadAudienceBuildings(),
        loadConstructionPhaseCatalog(),
      ]);
      if(g!==generation.current)return;
      if(result.status==="rejected")throw result.reason;
      setBuildings(result.value.items);
      setPhases(catalog.status==="fulfilled"?catalog.value?.items??LEGACY_CONSTRUCTION_PHASES:[]);
      setPhaseLoadFailed(catalog.status==="rejected");
      setReady(true);
    }
    catch(e){if(g===generation.current)setError(e instanceof Error?e.message:"Не удалось загрузить здания");}
    finally{if(g===generation.current)setLoading(false);}
  }
  useEffect(()=>{void load();return()=>{generation.current++;};},[]);
  async function reload(){
    if(!poll)return;const g=generation.current;setBusy(true);
    try{
      const next=await apiFetch<PollView>(`/v1/polls/${poll.id}`);if(g!==generation.current)return;
      setFresh(next);setVersion(next.version);setConflict(false);setBlocked(!next.can_manage||next.state!=="draft");
      setError(!next.can_manage||next.state!=="draft"?"Черновик больше недоступен для изменения. Ваш ввод сохранён.":"Актуальная карточка загружена. Сравните сохранённые параметры с вашим вводом перед сохранением.");
    }catch(e){if(g===generation.current)setError(e instanceof Error?e.message:"Карточка недоступна");}
    finally{if(g===generation.current)setBusy(false);}
  }
  async function save(){
    if(busy||!ready||conflict||blocked)return;
    let body:ReturnType<typeof pollDraftBody>;
    try{body=pollDraftBody(await form.validateFields(),poll?version:undefined);}catch(e){if(e instanceof Error)setError(e.message);return;}
    const fingerprint=JSON.stringify(body);if(intent.current&&intent.current!==fingerprint)key.current=crypto.randomUUID();intent.current=fingerprint;
    const g=generation.current;setBusy(true);setError(null);
    try{const result=await apiFetch<PollBase>(poll?`/v1/polls/${poll.id}`:"/v1/polls",{method:poll?"PATCH":"POST",idempotencyKey:key.current,body});if(g===generation.current)onSaved(result.id);}
    catch(e){if(g===generation.current){setConflict(isVersionConflict(e));setError(isVersionConflict(e)?"Черновик изменён. Загрузите актуальную карточку; ваш ввод сохранён.":e instanceof Error?e.message:"Не удалось сохранить черновик");}}
    finally{if(g===generation.current)setBusy(false);}
  }
  const missing=(poll?.building_ids??[]).filter(id=>!buildings.some(b=>b.id===id));
  const buildingOptions=sortBuildingOptions(buildings.map(b=>({value:b.id,label:b.name??`Здание ${b.code}`})));
  const phaseByBuilding=new Map(buildings.map(building=>[building.id,building.construction_phase]));
  return <ActionPanel open full title={poll?"Изменить черновик":"Новый опрос"} form={form} busy={busy} error={error} onCancel={onCancel}>
    <Typography.Paragraph>После открытия параметры фиксируются до окончания.</Typography.Paragraph>
    {loading&&<LoadingPlaceholder label="Загрузка зданий"/>}
    {!loading&&!ready&&<Button onClick={()=>void load()}>Повторить загрузку зданий</Button>}
    {conflict&&<Button disabled={busy} onClick={()=>void reload()}>Загрузить актуальную карточку</Button>}
    {fresh&&<><Alert type="info" showIcon message={`Сохранённая версия ${fresh.version}; ваш ввод ниже`}/><PollDetails poll={fresh}/></>}
    <Form form={form} layout="vertical" initialValues={initial.current} disabled={!ready||busy||blocked}>
      <Form.Item name="question" label="Вопрос" rules={[{required:true,whitespace:true,message:"Введите вопрос"}]}><Input.TextArea maxLength={2000} autoSize={{minRows:2,maxRows:6}}/></Form.Item>
      <Form.List name="options" rules={[{validator:async(_,values:unknown[])=>{if(!values||values.length<2||values.length>20)throw new Error("Нужно от 2 до 20 вариантов");}}]}>
        {(fields,{add,remove},{errors})=><>
          {fields.map((field,index)=><div key={field.key}>
            <Form.Item name={[field.name,"key"]} hidden><Input/></Form.Item>
            <Form.Item name={[field.name,"label"]} label={`Вариант ${index+1}`} rules={[{required:true,whitespace:true,message:"Введите вариант"}]}>
              <Input maxLength={300} suffix={
                <Button
                  size="icon"
                  className="size-9"
                  aria-label={`Удалить вариант ${index+1}`}
                  title="Удалить вариант"
                  icon={<Trash2 aria-hidden />}
                  disabled={!ready||busy||blocked||fields.length<=2}
                  onClick={()=>remove(field.name)}
                />
              }/>
            </Form.Item>
          </div>)}
          <Form.ErrorList errors={errors}/>
          <Button disabled={!ready||busy||blocked||fields.length>=20} onClick={()=>add(newPollOption())}>Добавить вариант</Button>
        </>}
      </Form.List>
      <div className="my-4 [&>.cabinet-field]:mb-2">
        <Form.Item name="building_ids" label="Здания опроса" rules={[{required:true,message:"Выберите здания"},{type:"array",max:100,message:"Выберите не более 100 зданий"},{validator:async(_,ids:string[])=>{if(ids?.some(id=>!phaseByBuilding.has(id)))throw new Error("Замените удалённое здание действующим");}}]}>
          <Select mode="multiple" options={[...buildingOptions,...missing.map(id=>({value:id,label:"Удалённое здание — замените"}))]}/>
        </Form.Item>
        {ready&&<BuildingAudiencePresets form={form} buildingIds={buildingOptions.map(option=>option.value)}
          phaseByBuilding={phaseByBuilding} phases={phases} disabled={busy||blocked}/>}
        {phaseLoadFailed&&<Typography.Text type="secondary" className="block mt-2">Не удалось загрузить очереди строительства.</Typography.Text>}
      </div>
      <Form.Item name="closes_at" label="Окончание, Алматы" rules={[{required:true,message:"Укажите окончание"}]}><DeadlineDatePicker timeZone="Asia/Almaty" showTime format="DD.MM.YYYY HH:mm"/></Form.Item>
      <Space><Button type="primary" loading={busy} disabled={!ready||conflict||blocked} onClick={()=>void save()}>Сохранить черновик</Button></Space>
    </Form>
  </ActionPanel>;
}
