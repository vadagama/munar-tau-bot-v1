import { CarFront, ChevronRight, DoorOpen, Fence, Plus, Sparkles, SquareParking } from "lucide-react";
import { useState } from "react";
import { newId, applicationArchive, applicationKinds, applicationLabels, cleaningKind, dateLabel, entry, makeNotice, nextNumber, placeKinds, today, type Application, type Attachment, type Workspace } from "./model";
import { Badge, Button, Empty, Field, Files, Input, LinkButton, MessageForm, Page, Panel, RecordPreview, Scope, Select, Textarea, Thread, type Update } from "./ui";

const [gateKind, vehicleKind, parkingKind, entranceKind] = applicationKinds;
const deliveryKind = "Доставка через главный въезд";
const isGate = (kind: string) => kind === gateKind || kind === deliveryKind;
const statusLabel = (app: Application) => app.kind === cleaningKind && app.state === "accepted" ? "Принята в работу" : applicationLabels[app.state];
const kindTiles = [
  { id: "gate", label: gateKind, Icon: Fence },
  { id: "vehicle", label: vehicleKind, Icon: CarFront },
  { id: "parking", label: parkingKind, Icon: SquareParking },
  { id: "entrance", label: entranceKind, Icon: DoorOpen },
  { id: "cleaning", label: cleaningKind, Icon: Sparkles },
];

export function Applications({ workspace }: { workspace: Workspace }) {
  const [archive, setArchive] = useState(false);
  const rows = workspace.applications.filter(item => applicationArchive(item) === archive);
  return <><Page title="Заявки" detail="Проезд, постоянные пропуска и клининг" action={<LinkButton primary to="/application/new"><Plus size={17} /> Новая заявка</LinkButton>} />
    <Scope archive={archive} setArchive={setArchive} />
    <div className="list record-list">{rows.length ? rows.map(item => <RecordPreview key={item.id} to={`/application/${item.id}`}
      title={item.kind} meta={[item.number ?? "Черновик", item.plate].filter(Boolean).join(" · ")} place={item.barrier || item.place}
      at={item.at} language={workspace.language} status={statusLabel(item)} />)
      : <Empty>В этом списке пока нет заявок.</Empty>}</div>
  </>;
}
export function NewApplication({ kindId, workspace, update }: { kindId?: string; workspace: Workspace; update: Update }) {
  const selected = kindTiles.find(item => item.id === kindId);
  if (selected) return <ApplicationForm kind={selected.label} workspace={workspace} update={update} />;

  return <>
    <Page title="Новая заявка" back="/applications" />
    <Panel title="Вид заявки">
      <div className="kind-tiles">
        {kindTiles.map(({ id, label, Icon }) => <a className="kind-tile" key={id} href={`#/application/new/${id}`}>
          <span className="tile-icon"><Icon size={19} aria-hidden="true" /></span>
          <ChevronRight className="kind-arrow" size={17} aria-hidden="true" />
          <span>{label}</span>
        </a>)}
      </div>
    </Panel>
  </>;
}

export function ApplicationForm({ app, kind, workspace, update }: { app?: Application; kind: string; workspace: Workspace; update: Update }) {
  const [place, setPlace] = useState(app?.place ?? "");
  const [name, setName] = useState(app?.name ?? "");
  const [schedule, setSchedule] = useState(Boolean(app?.when));
  const [files, setFiles] = useState<Attachment[]>(app?.files ?? []);
  const [error, setError] = useState("");
  const gate = isGate(kind);
  const cleaning = kind === cleaningKind;
  const requiresPlate = kind !== entranceKind && !cleaning;
  const requiresPlace = kind !== gateKind;
  const address = workspace.places.find(item => item.label === place);
  const places = workspace.places.filter(item => item.state === "active" && (gate || cleaning || (
    kind === parkingKind ? item.kind === placeKinds[1] : item.role === "Собственник" && (
      kind !== entranceKind || item.kind === placeKinds[0] || item.kind === placeKinds[3]
    )
  )));
  const recipients = [workspace.profile?.name ?? "", ...workspace.grants.filter(item => !item.invite && item.place === address?.id).map(item => item.name)];
  const back = app ? `/application/${app.id}` : "/application/new";
  return <><Page title={app ? "Редактировать заявку" : "Параметры заявки"} detail={kind} back={back} />
    <Panel><form onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const get = (key: string) => String(form.get(key) ?? "").trim();
      if (requiresPlate && !get("plate")) { setError("Укажите госномер автомобиля."); return; }
      if (cleaning && !get("text")) { setError("Опишите, какая уборка нужна."); return; }
      if (kind === deliveryKind && !get("text")) { setError("Укажите, что доставляют."); return; }
      if (schedule && gate && get("when") <= today() + "T00:00") { setError("Выберите актуальную дату проезда."); return; }
      const id = app?.id ?? newId();
      const next: Application = { id, at: app ? app.at : new Date().toISOString(), kind, place, name, barrier: kind === deliveryKind ? "Главный въезд" : get("barrier"),
        plate: get("plate").toUpperCase(), entrance: app?.entrance ?? "", when: get("when"), link: get("tracking"), text: get("text"),
        files: kind === entranceKind ? files : [], state: "draft", thread: [] };
      update(previous => ({ ...previous, applications: [next, ...previous.applications.filter(item => item.id !== id)] }), "Черновик заявки сохранён");
      location.hash = `/application/${id}`;
    }}>
      {requiresPlace && <Field label="Помещение"><Select options={places.map(item => item.label)} value={place} onChange={value => { setPlace(value); setName(""); }}
        placeholder={places.length ? undefined : "Нет подходящих помещений"} /></Field>}
      {kind === gateKind && <Field label="Ограждение"><Select name="barrier" defaultValue={app?.barrier ?? ""}
        options={["Главный въезд", "Западный въезд", "Ворота паркинга 2"]} placeholder="Выберите ограждение" /></Field>}
      {requiresPlate && <Field label="Госномер"><Input name="plate" required maxLength={30} defaultValue={app?.plate} placeholder="217 ABC 02" /></Field>}
      {cleaning && <>
        <Field label="Желаемые дата и время по Алматы (необязательно)"><Input name="when" type="datetime-local" min={today() + "T00:00"} defaultValue={app?.when} /></Field>
        <Field label="Что нужно убрать"><Textarea required name="text" maxLength={3000} defaultValue={app?.text} /></Field>
      </>}
      {place && (kind === entranceKind || kind === vehicleKind) && <Field label="Получатель пропуска"><Select options={recipients} value={name} onChange={setName} /></Field>}
      {kind === entranceKind && <><p className="muted">Для отправки понадобится фотография получателя.</p>
        <Files items={files} change={setFiles} accept="image/*" limit={1} /></>}
      {gate && <>
        <Field label="Когда открыть"><Select value={schedule ? "scheduled" : "now"} onChange={value => setSchedule(value === "scheduled")}
          options={[{ id: "now", label: "По прибытии" }, { id: "scheduled", label: "К указанному времени" }]} placeholder={null} /></Field>
        {schedule && <Field label="Ожидаемое прибытие по Алматы"><Input required name="when" type="datetime-local" min={today() + "T00:00"} defaultValue={app?.when} /></Field>}
        <Field label="Ссылка на отслеживание (необязательно)"><Input type="url" name="tracking" defaultValue={app?.link} pattern="https?://.+" /></Field>
        <Field label={kind === deliveryKind ? "Что доставляют" : "Комментарий (необязательно)"}><Textarea name="text" required={kind === deliveryKind} maxLength={3000} defaultValue={app?.text} /></Field>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><Button disabled={requiresPlace && !place}>Сохранить черновик</Button><LinkButton to={back}>Отменить</LinkButton></div>
    </form></Panel>
  </>;
}
export function ApplicationCard({ app, workspace, update }: { app: Application; workspace: Workspace; update: Update }) {
  const [action, setAction] = useState("");
  const archived = applicationArchive(app);
  const draft = app.state === "draft";
  const ready = !draft || app.kind !== entranceKind || app.files.length > 0;
  function patch(partial: Partial<Application>, message: string, incoming = false) {
    update(previous => ({ ...previous, applications: previous.applications.map(item => item.id === app.id ? { ...item, ...partial } : item),
      notices: incoming ? [makeNotice(message, app.kind, `/application/${app.id}`), ...previous.notices] : previous.notices }), message);
    setAction("");
  }
  const actions: Record<string, string> = {
    clarify: "Ответить на уточнение", return: "Вернуть на доработку", request_cancel: "Запросить отмену",
  };
  return <><Page title={app.number ?? "Черновик заявки"} detail={app.kind} back="/applications" />
    <div className="detail-layout"><div className="stack">
      <Panel title="Сведения"><dl className="data">{[
        ["Помещение", app.place], ["Ограждение", app.barrier], ["Госномер", app.plate], ["Получатель", app.name], ["Подъезд", app.entrance],
        ["Создана", app.at ? dateLabel(app.at, workspace.language) : ""],
        ["Желаемые дата и время по Алматы", app.kind === cleaningKind ? app.when.replace("T", " · ") : ""],
        ["Прибытие", isGate(app.kind) ? app.when.replace("T", " · ") || "По прибытии" : ""],
      ].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {app.text && <p className="body-text">{app.text}</p>}
        {app.link && /^https?:\/\//i.test(app.link) && <a href={app.link} target="_blank" rel="noreferrer">Отслеживание</a>}
        <Files items={app.files} change={draft && app.kind === entranceKind ? files => patch({ files }, "Фото сохранено") : undefined} accept="image/*" limit={1} />
      </Panel>
      {!draft && <Panel title="Переписка"><Thread messages={app.thread} />
        {!archived && <MessageForm onSend={text => patch({ thread: [...app.thread, entry(text)] }, "Сообщение отправлено")} />}
      </Panel>}
      {action && <Panel title={actions[action]}><MessageForm label={action === "clarify" ? "Уточнение" : "Причина"} onSend={text => {
        patch({ thread: [...app.thread, entry(`${actions[action]} · ${text}`)], ...(action === "request_cancel" ? { cancelRequested: true } : { state: "accepted" }) }, "Сообщение отправлено");
      }} /></Panel>}
    </div><aside className="stack"><Panel title="Статус"><Badge variant="secondary">{statusLabel(app)}</Badge>
      {draft && <><div className="actions"><Button disabled={!ready} onClick={() => patch({ state: "new", number: nextNumber("П", workspace.applications) }, "Заявка отправлена", true)}>Отправить заявку</Button>
        <LinkButton to={`/application/${app.id}/edit`}>Редактировать</LinkButton></div>{!ready && <p className="muted">Прикрепите фотографию получателя.</p>}</>}
      {app.state === "new" && <Button variant="outline" onClick={() => patch({ state: "canceled" }, "Заявка отменена")}>Отменить заявку</Button>}
      {app.state === "clarification" && <Button onClick={() => setAction("clarify")}>Ответить на уточнение</Button>}
      {app.state === "opened" && <div className="actions"><Button onClick={() => patch({ state: "closed" }, "Результат подтверждён")}>Подтвердить выполнение</Button>
        <Button variant="outline" onClick={() => setAction("return")}>Вернуть на доработку</Button></div>}
      {!draft && !archived && app.state !== "new" && (app.cancelRequested ? <p className="muted">Отмена запрошена</p> : <Button variant="outline" onClick={() => setAction("request_cancel")}>Запросить отмену</Button>)}
    </Panel></aside></div>
  </>;
}
