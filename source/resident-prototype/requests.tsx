import { ListFilter, Plus, Search, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { newId, dateLabel, entry, kinds, makeNotice, nextNumber, ticketArchive, ticketLabels, type Attachment, type Ticket, type Workspace } from "./model";
import { Badge, Button, Empty, Field, Files, Input, LinkButton, MessageForm, Page, Panel, RecordPreview, Scope, Select, Textarea, Thread, type Update } from "./ui";

export function Requests({ workspace }: { workspace: Workspace }) {
  const [archive, setArchive] = useState(false);
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [kind, setKind] = useState("");
  const [state, setState] = useState("");
  const filterCount = Number(Boolean(kind)) + Number(Boolean(state));
  const terms = search.trim().toLocaleLowerCase().split(/\s+/);
  const scope = workspace.tickets.filter(ticket => ticketArchive(ticket) === archive);
  const statusOptions = Object.entries(ticketLabels).filter(([id]) => scope.some(ticket => ticket.state === id))
    .map(([id, label]) => ({ id, label }));
  const list = scope.filter(ticket => {
    const searchable = [ticket.number, ticket.place, ticket.text].join(" ").toLocaleLowerCase();
    return (!kind || ticket.kind === kind) && (!state || ticket.state === state) && terms.every(term => searchable.includes(term));
  });
  return <>
    <Page title="Мои обращения" detail="Статусы, переписка и результаты работ" action={<LinkButton primary to="/request/new"><Plus size={17} /> Новое обращение</LinkButton>} />
    <Scope archive={archive} setArchive={value => { setArchive(value); setState(""); }} />
    <div className="request-search">
      <div className="request-search-field">
        <Search size={18} aria-hidden="true" />
        <Input type="search" aria-label="Поиск обращений" placeholder="Номер, адрес или название" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <Button type="button" variant={filtersOpen || filterCount ? "secondary" : "outline"} size="icon"
        aria-label={filterCount ? `Фильтры, выбрано ${filterCount}` : "Фильтры"}
        aria-expanded={filtersOpen} aria-controls="request-filters" onClick={() => setFiltersOpen(open => !open)}>
        <ListFilter aria-hidden="true" />
        {filterCount > 0 && <span className="request-filter-count" aria-hidden="true">{filterCount}</span>}
      </Button>
    </div>
    <div id="request-filters" hidden={!filtersOpen}>
      {filtersOpen && <Panel>
        <div className="shortcut-grid">
          <Field label="Вид обращения"><Select options={kinds} value={kind} onChange={setKind} placeholder="Все виды" required={false} /></Field>
          <Field label="Статус"><Select options={statusOptions} value={state} onChange={setState} placeholder="Все статусы" required={false} /></Field>
        </div>
        {filterCount > 0 && <Button type="button" variant="outline" onClick={() => { setKind(""); setState(""); }}>Сбросить фильтры</Button>}
      </Panel>}
    </div>
    <div className="list record-list">{list.length ? list.map(ticket =>
      <RecordPreview key={ticket.id} to={`/request/${ticket.id}`} title={ticket.text} meta={`${ticket.number ?? "Черновик"} · ${ticket.kind}`}
        at={ticket.at} language={workspace.language} status={ticketLabels[ticket.state]} />
    ) : <Empty>{search.trim() || filterCount ? "По запросу и фильтрам ничего не найдено." : "В этом списке пока нет обращений."}</Empty>}</div>
  </>;
}

export function RequestForm({ ticket, workspace, update }: { ticket?: Ticket; workspace: Workspace; update: Update }) {
  const [kind, setKind] = useState(ticket?.kind ?? "");
  const existingPlace = workspace.places.find(place => place.label === ticket?.place);
  const [target, setTarget] = useState(existingPlace ? "Моё помещение" : ticket?.place.startsWith("Дом") ? "Общее имущество в доме" : ticket?.place ? "Территория ЖК" : "");
  const [place, setPlace] = useState(existingPlace?.label ?? "");
  const [house, setHouse] = useState(ticket?.place.match(/^Дом (\d+)/)?.[1] ?? "");
  const [locationDetail, setLocationDetail] = useState(ticket?.place.split(" · ")[1] ?? "");
  const [text, setText] = useState(ticket?.text ?? "");
  const [files, setFiles] = useState<Attachment[]>(ticket?.files ?? []);
  const myPlaces = workspace.places.filter(place => place.state === "active");
  function save() {
    if (!text.trim()) return;
    const id = ticket?.id ?? newId();
    const address = target === "Моё помещение" ? place : [target === "Территория ЖК" ? "Территория ЖК" : `Дом ${house}`, locationDetail.trim()].filter(Boolean).join(" · ");
    const next: Ticket = { id, kind, place: address, text: text.trim(), state: "draft", files,
      at: ticket?.at ?? new Date().toISOString(), thread: [], shared: [] };
    update(previous => ({ ...previous, tickets: [next, ...previous.tickets.filter(item => item.id !== id)] }), "Черновик сохранён");
    location.hash = `/request/${id}`;
  }
  return <><Page title={ticket ? "Редактировать обращение" : "Новое обращение"} back={ticket ? `/request/${ticket.id}` : "/requests"} />
    <Panel><form onSubmit={e => { e.preventDefault(); save(); }}>
      <Field label="Вид обращения"><Select options={kinds} value={kind} onChange={setKind} /></Field>
      {kind === kinds[3] && <p className="warning"><TriangleAlert size={20} /> При непосредственной угрозе жизни звоните <a href="tel:112">112</a>.</p>}
      <Field label="Где возникла проблема"><Select options={[...(myPlaces.length ? ["Моё помещение"] : []), "Общее имущество в доме", "Территория ЖК"]} value={target} onChange={setTarget} /></Field>
      {target === "Моё помещение" && <Field label="Помещение"><Select options={myPlaces.map(item => item.label)} value={place} onChange={setPlace} /></Field>}
      {target === "Общее имущество в доме" && <Field label="Дом"><Select options={["4", "7", "12", "19"].map(id => ({ id, label: `Дом ${id}` }))} value={house} onChange={setHouse} /></Field>}
      {target && target !== "Моё помещение" && <Field label="Уточните место"><Input maxLength={120} value={locationDetail} onChange={e => setLocationDetail(e.target.value)} placeholder="Например, у детской площадки" /></Field>}
      <Field label="Описание"><Textarea required maxLength={3000} value={text} onChange={e => setText(e.target.value)} /></Field>
      <Files items={files} change={setFiles} />
      <div className="actions"><Button disabled={!text.trim()}>Сохранить черновик</Button><LinkButton to={ticket ? `/request/${ticket.id}` : "/requests"}>Отменить</LinkButton></div>
    </form></Panel>
  </>;
}

export function RequestCard({ ticket, workspace, update }: { ticket: Ticket; workspace: Workspace; update: Update }) {
  const [action, setAction] = useState("");
  const [rating, setRating] = useState("5");
  const [person, setPerson] = useState("");
  const [alternative, setAlternative] = useState({ date: "", from: "", to: "" });
  const [visitError, setVisitError] = useState("");
  const draft = ticket.state === "draft";
  const archived = ticketArchive(ticket);
  const place = workspace.places.find(item => item.label === ticket.place && item.state === "active");
  const members = workspace.grants.filter(grant => !grant.invite && grant.place === place?.id && !ticket.shared.includes(grant.id));
  function patch(changes: Partial<Ticket>, message: string, incoming = false) {
    update(previous => ({ ...previous, tickets: previous.tickets.map(item => item.id === ticket.id ? { ...item, ...changes } : item),
      notices: incoming && previous.modes.statuses !== "off" ? [makeNotice(message, ticket.number ?? ticket.text, `/request/${ticket.id}`), ...previous.notices] : previous.notices }), message);
    setAction("");
  }
  function remove() {
    update(previous => ({ ...previous, tickets: previous.tickets.filter(item => item.id !== ticket.id) }), "Черновик удалён");
    location.hash = "/requests";
  }
  const addMessage = (text: string, files?: Attachment[]) => [...ticket.thread, entry(text, "Вы", files)];
  return <>
    <Page title={ticket.number ?? "Черновик обращения"} detail={`${ticket.kind} · ${ticket.place}`} back="/requests" />
    <div className="detail-layout"><div className="stack">
      <Panel title="Описание"><p className="body-text">{ticket.text}</p><Files items={ticket.files} /></Panel>
      {!draft && <Panel title="Переписка"><Thread messages={ticket.thread} />
        {!archived && <MessageForm attachments onSend={(text, files) => patch({
          thread: addMessage(text, files), ...(ticket.state === "clarification" ? { state: "reviewing" } : {}),
        }, "Сообщение отправлено")} />}
      </Panel>}
      {ticket.visit && <Panel title="Визит исполнителя">
        <p>{ticket.visit.date.split("-").reverse().join(".")} · {ticket.visit.from}–{ticket.visit.to}</p>
        <p className="muted">{({ proposed: "Предложен", confirmed: "Согласован", declined: "Нужно выбрать другое время", suggested: "Ожидает ответа исполнителя" })[ticket.visit.state]}</p>
        {!archived && <div className="actions">
          {ticket.visit.state === "proposed" && <Button onClick={() => patch({ visit: { ...ticket.visit!, state: "confirmed" }, thread: addMessage("Время визита подтверждено.") }, "Визит подтверждён")}>Подтвердить время</Button>}
          <Button variant="outline" onClick={() => setAction("visit")}>Предложить другое время</Button>
          {ticket.visit.state === "confirmed" && Date.parse(`${ticket.visit.date}T${ticket.visit.to}:00+05:00`) < Date.now() &&
            <Button variant="outline" onClick={() => setAction("no_show")}>Исполнитель не пришёл</Button>}
        </div>}
        {action === "no_show" && <MessageForm label="Что произошло" onSend={text => patch({
          visit: { ...ticket.visit!, state: "declined" }, thread: addMessage(`Исполнитель не пришёл · ${text}`),
        }, "Отметка о визите сохранена")} />}
        {action === "visit" && <form onSubmit={e => {
          e.preventDefault();
          if (alternative.from >= alternative.to) { setVisitError("Время окончания должно быть позже начала."); return; }
          setVisitError("");
          patch({ visit: { ...alternative, state: "suggested" }, thread: addMessage("Предложено другое время визита.") }, "Предложение сохранено");
        }}>
          <div className="form-grid">{(["date", "from", "to"] as const).map((name, index) => <Field key={name} label={(["Дата", "Начало", "Окончание"] as const)[index]!}>
            <Input type={name === "date" ? "date" : "time"} required value={alternative[name]} onChange={e => setAlternative({ ...alternative, [name]: e.target.value })} /></Field>)}</div>
          {visitError && <p role="alert" className="error">{visitError}</p>}<Button>Предложить время</Button>
        </form>}
      </Panel>}
      {ticket.report && <Panel title="Отчёт о результате"><p className="body-text">{ticket.report}</p>
        {ticket.state === "result" && <div className="actions"><Button onClick={() => patch({ state: "closed", thread: addMessage("Результат подтверждён.") }, "Обращение закрыто")}>Подтвердить результат</Button>
          <Button variant="outline" onClick={() => setAction("return")}>Вернуть на доработку</Button></div>}
      </Panel>}
      {action && ["return", "cancel", "appeal", "reopen"].includes(action) && <Panel title={{ return: "Что нужно исправить", cancel: "Причина отмены", appeal: "Причина апелляции", reopen: "Причина повторного открытия" }[action]}>
        <MessageForm label="Причина" onSend={text => {
          const cancelPending = action === "cancel" && !["new", "reviewing"].includes(ticket.state);
          const state = action === "return" || action === "reopen" ? "rework"
            : action === "cancel" && !cancelPending ? "canceled" : ticket.state;
          const verb = ({ return: "Доработка", cancel: "Отмена", appeal: "Апелляция", reopen: "Повторное открытие" })[action];
          patch({ state, thread: addMessage(`${verb} · ${text}`), ...(action === "appeal" ? { appeal: text } : {}), ...(cancelPending ? { cancelRequested: true } : {}) },
            ({ return: "Обращение возвращено на доработку", cancel: cancelPending ? "Отмена запрошена" : "Обращение отменено", appeal: "Апелляция отправлена", reopen: "Обращение открыто повторно" })[action]!);
        }} />
      </Panel>}
      {ticket.state === "closed" && <Panel title="Оценка работы">
        {ticket.rating ? <p>Ваша оценка · {ticket.rating} из 5</p> : <form onSubmit={e => {
          e.preventDefault(); const comment = String(new FormData(e.currentTarget).get("comment") ?? "").trim();
          patch({ rating: Number(rating), thread: addMessage(`Оценка ${rating} из 5${comment ? ` · ${comment}` : ""}`) }, "Оценка сохранена");
        }}><Field label="Оценка из 5"><Select options={["1", "2", "3", "4", "5"]} value={rating} onChange={setRating} /></Field>
          <Field label="Комментарий (необязательно)"><Textarea name="comment" maxLength={3000} /></Field><Button>Сохранить оценку</Button></form>}
      </Panel>}
    </div><aside className="stack">
      <Panel title="Статус"><Badge variant="secondary">{ticketLabels[ticket.state]}</Badge><p className="muted">{dateLabel(ticket.at, workspace.language)}</p>
        {draft && <div className="actions">
          <Button onClick={() => patch({ number: nextNumber("З", workspace.tickets), state: "new" }, "Обращение отправлено", true)}>Отправить в ОСИ</Button>
          <LinkButton to={`/request/${ticket.id}/edit`}>Редактировать</LinkButton>
          <Button variant="outline" onClick={() => setAction("delete")}>Удалить черновик</Button>
          {action === "delete" && <><p>Удалить черновик и его файлы?</p><Button variant="destructive" onClick={remove}>Удалить</Button><Button variant="ghost" onClick={() => setAction("")}>Оставить</Button></>}
        </div>}
        {!draft && !archived && (ticket.cancelRequested ? <p>Отмена запрошена.</p> :
          <Button variant="outline" onClick={() => setAction("cancel")}>Отменить обращение</Button>)}
        {archived && <div className="actions">
          {ticket.state === "rejected" && !ticket.appeal && <Button variant="outline" onClick={() => setAction("appeal")}>Подать апелляцию</Button>}
          {ticket.appeal && <p>Апелляция отправлена.</p>}
          {ticket.state === "closed" && <Button variant="outline" onClick={() => setAction("reopen")}>Открыть повторно</Button>}
        </div>}
      </Panel>
      {!draft && place && <Panel title="Совместный доступ">
        {ticket.shared.length === 0 && <p className="muted">Доступ только у вас и ОСИ.</p>}
        {ticket.shared.map(id => <div className="access-row" key={id}><span>{workspace.grants.find(grant => grant.id === id)?.name ?? "Житель"}</span>
          <Button size="sm" variant="outline" onClick={() => patch({ shared: ticket.shared.filter(item => item !== id) }, "Доступ отозван")}>Отозвать</Button></div>)}
        {!archived && members.length > 0 && <form onSubmit={e => { e.preventDefault(); patch({ shared: [...ticket.shared, person] }, "Доступ предоставлен"); setPerson(""); }}>
          <Field label="Житель"><Select options={members.map(item => ({ id: item.id, label: item.name }))} value={person} onChange={setPerson} /></Field>
          <Button variant="outline">Предоставить доступ</Button>
        </form>}
      </Panel>}
    </aside></div>
  </>;
}
