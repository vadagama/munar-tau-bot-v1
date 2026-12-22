import { useState } from "react";
import { Building2, CircleHelp, Copy, FlaskConical, Link2, MailPlus, Plus, Settings2 } from "lucide-react";
import { newId, cleaningKind, entry, makeNotice, placeKinds, roles, seed, type Language, type Mode, type Profile, type Workspace } from "./model";
import { Badge, Button, Empty, Field, Input, LinkButton, Page, Panel, Row, Select, type Update } from "./ui";

const profileStatus = { pending: "На проверке", active: "Подтверждена", clarification: "Требуется уточнение", rejected: "Отклонена" };
const settingsLabels = {
  ru: { title: "Настройки", language: "Язык", news: "Новости", reports: "Опубликованные отчёты", statuses: "Статусы обращений", immediate: "Сразу", digest: "Сводка", off: "Выключено", heading: "Доставка уведомлений", saved: "Настройки сохранены" },
  kk: { title: "Баптаулар", language: "Тіл", news: "Жаңалықтар", reports: "Жарияланған есептер", statuses: "Өтініш күйлері", immediate: "Бірден", digest: "Шолу", off: "Өшіру", heading: "Хабарландыруларды алу", saved: "Баптаулар сақталды" },
};
export function Settings({ workspace, update }: { workspace: Workspace; update: Update }) {
  const labels = settingsLabels[workspace.language];
  return <><Page title={labels.title} back="/profile" /><Panel title={labels.language}>
    <div className="segments" aria-label={labels.language}>{(["ru", "kk"] as const).map(lang =>
      <button type="button" key={lang} aria-pressed={workspace.language === lang} onClick={() => update(p => ({ ...p, language: lang }), settingsLabels[lang].saved)}>{lang === "ru" ? "Русский" : "Қазақша"}</button>)}</div>
  </Panel><Panel title={labels.heading}><div className="settings-grid">{(["news", "reports", "statuses"] as const).map(key => <Field key={key} label={labels[key]}>
    <Select options={(key === "statuses" ? ["immediate", "off"] as const : ["immediate", "digest", "off"] as const).map(id => ({ id, label: labels[id] }))}
      value={workspace.modes[key]} onChange={mode => update(p => ({ ...p, modes: { ...p.modes, [key]: mode as Mode } }), labels.saved)} />
  </Field>)}</div></Panel></>;
}

export function ProfilePage({ workspace, update, signOut }: { workspace: Workspace; update: Update; signOut: () => void }) {
  const profile = workspace.profile;
  const [confirm, setConfirm] = useState("");
  return <><Page title="Профиль" /><Panel title={profile?.name ?? "Анкета жителя"}>
    {profile ? <><p>{profile.phone}</p><Badge variant="secondary">{profileStatus[profile.status]}</Badge>
      {profile.status === "clarification" && <p>ОСИ просит проверить имя и номер телефона.</p>}
      {profile.correction && <p className="muted">На проверке изменение данных · {profile.correction.name}, {profile.correction.phone}</p>}
      <div className="actions"><LinkButton to="/register">Исправить данные</LinkButton>
        <Button variant="outline" onClick={() => setConfirm("delete")}>Удалить анкету</Button></div>
    </> : <><p className="muted">Укажите имя и номер телефона, чтобы ОСИ могла подтвердить профиль.</p><LinkButton primary to="/register">Регистрация</LinkButton></>}
    {confirm === "delete" && <div className="stack"><p>Удаление анкеты прекращает доступ и отзывает связи с помещениями. История обращений сохраняется.</p>
      <div className="actions"><Button variant="destructive" onClick={() => { update(p => ({ ...p, profile: null, places: [], grants: [], tickets: p.tickets.map(ticket => ({ ...ticket, shared: [] })) }), "Анкета удалена"); setConfirm(""); }}>Удалить анкету</Button>
        <Button variant="outline" onClick={() => setConfirm("")}>Отменить</Button></div></div>}
  </Panel><div className="list profile-links">
    {profile?.status === "active" && <Row to="/places" title="Мои помещения" meta="Квартиры, парковки и кладовки" icon={<Building2 size={18} aria-hidden="true" />} />}
    {profile?.status === "active" && <Row to="/settings" title="Настройки" meta="Язык и доставка уведомлений" icon={<Settings2 size={18} aria-hidden="true" />} />}
    <Row to="/help" title="Справка" meta="Как подать обращение и оформить пропуск" icon={<CircleHelp size={18} aria-hidden="true" />} />
    <Row to="/demo" title="Демо-события" meta="Воспроизвести ответ ОСИ, исполнителя или охраны" icon={<FlaskConical size={18} aria-hidden="true" />} />
  </div><div className="actions spaced"><Button variant="outline" onClick={signOut}>Выйти из приложения</Button>
    <Button variant="ghost" onClick={() => setConfirm("reset")}>Восстановить демо-данные</Button></div>
    {confirm === "reset" && <Panel title="Восстановить демо-данные?"><p>Созданные в этом браузере анкеты, обращения и файлы будут удалены.</p>
      <div className="actions"><Button variant="destructive" onClick={() => { update(() => seed(), "Демо-данные восстановлены"); setConfirm(""); }}>Восстановить</Button>
        <Button variant="outline" onClick={() => setConfirm("")}>Отменить</Button></div></Panel>}
  </>;
}

export function Register({ workspace, update }: { workspace: Workspace; update: Update }) {
  const profile = workspace.profile;
  const [lang, setLang] = useState<Language>(workspace.language);
  const [error, setError] = useState("");
  return <><Page title={profile ? "Исправить данные анкеты" : "Регистрация"} back="/profile" /><Panel>
    <form onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const name = String(form.get("name") ?? "").trim();
      const phone = String(form.get("phone") ?? "").trim();
      const digits = phone.replace(/\D/g, "");
      if (name.length < 2 || !/^[78]\d{10}$/.test(digits)) { setError("Проверьте имя и номер телефона в формате +7 700 000 00 00."); return; }
      const identity = { name, phone: "+7" + digits.slice(1) };
      const next: Profile = profile?.status === "active" ? { ...profile, correction: identity } : { ...identity, status: "pending" };
      update(p => ({ ...p, profile: next, language: lang }), "Анкета отправлена на проверку");
      location.hash = "/profile";
    }}>
      <Field label="Язык"><Select options={[{ id: "ru", label: "Русский" }, { id: "kk", label: "Қазақша" }]} value={lang} onChange={value => setLang(value as Language)} /></Field>
      <Field label="Имя и фамилия"><Input name="name" autoComplete="name" maxLength={120} required defaultValue={profile?.correction?.name ?? profile?.name} /></Field>
      <Field label="Телефон"><Input name="phone" autoComplete="tel" type="tel" maxLength={24} required defaultValue={profile?.correction?.phone ?? profile?.phone} /></Field>
      <label className="check"><input required type="checkbox" /> Согласен на обработку имени и телефона для проверки анкеты и связи с ОСИ в рамках демонстрации.</label>
      {error && <p className="error" role="alert">{error}</p>}
      <Button>Отправить на проверку</Button>
    </form>
  </Panel></>;
}

export function Places({ workspace, update }: { workspace: Workspace; update: Update }) {
  return <><Page title="Мои помещения" detail="Подтверждённые помещения и анкеты на проверке" back="/profile" action={<LinkButton primary to="/places/add"><Plus size={17} /> Добавить помещение</LinkButton>} />
    <div className="list">{workspace.places.length ? workspace.places.map(place => <Row key={place.id} to={`/places/view/${place.id}`} title={place.label}
      meta={`${place.kind} · ${place.role}`} status={place.state === "active" ? "Подтверждено" : "На проверке"} icon={<Building2 size={19} />} />) : <Empty>У вас пока нет помещений.</Empty>}</div>
    <Accesses workspace={workspace} update={update} />
  </>;
}

const [apartment, parkingSpace, storage, commercial] = placeKinds;
const premisesCatalog: { building: string; numbers: Partial<Record<string, readonly string[]>> }[] = [
  { building: "Дом 4", numbers: { [apartment]: ["1", "2", "3", "4", "5", "6"], [storage]: ["101", "102"], [commercial]: ["1А", "1Б"] } },
  { building: "Дом 7", numbers: { [apartment]: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], [storage]: ["105", "106", "107"], [commercial]: ["2А", "2Б"] } },
  { building: "Дом 12", numbers: { [apartment]: ["1", "2", "3", "4", "5", "6"], [storage]: ["110", "111"], [commercial]: ["3А", "3Б"] } },
  { building: "Дом 19", numbers: { [apartment]: ["7", "8", "9", "10", "11", "12", "13", "14"], [storage]: ["115", "116"], [commercial]: ["4А", "4Б"] } },
  { building: "Паркинг 1", numbers: { [parkingSpace]: ["1", "2", "3", "4", "5"] } },
  { building: "Паркинг 2", numbers: { [parkingSpace]: ["45", "46", "47", "48", "49", "50"] } },
];

export function AddPlace({ workspace, update }: { workspace: Workspace; update: Update }) {
  const [kind, setKind] = useState("");
  const [role, setRole] = useState("");
  const [house, setHouse] = useState("");
  const [number, setNumber] = useState("");
  const buildings = premisesCatalog.filter(item => item.numbers[kind]);
  const labelFor = (value: string) => `${house} · ${kind.toLowerCase()} ${value}`;
  const options = (buildings.find(item => item.building === house)?.numbers[kind] ?? []).filter(value =>
    !workspace.places.some(item => item.label.toLowerCase() === labelFor(value).toLowerCase()
      || (kind === parkingSpace && item.label.toLowerCase() === `${house} · место ${value}`.toLowerCase())));
  return <><Page title="Добавить помещение" back="/places" /><Panel><form onSubmit={e => {
    e.preventDefault();
    if (!options.includes(number)) return;
    const label = labelFor(number);
    update(p => ({ ...p, places: [...p.places, { id: newId(), label, kind, role, state: "pending" }] }), "Анкета помещения отправлена");
    location.hash = "/places";
  }}>
    <Field label="Тип помещения"><Select options={placeKinds} value={kind} onChange={value => { setKind(value); setHouse(""); setNumber(""); }} /></Field>
    {kind && <Field label={kind === parkingSpace ? "Паркинг" : "Дом"}><Select options={buildings.map(item => item.building)} value={house}
      onChange={value => { setHouse(value); setNumber(""); }} /></Field>}
    <Field label="Номер помещения"><Select options={options} value={number} onChange={setNumber} disabled={!options.length}
      placeholder={!house ? "Сначала выберите дом или паркинг" : options.length ? "Выберите номер" : "Нет доступных номеров"} /></Field>
    <Field label="Связь с помещением"><Select options={roles} value={role} onChange={setRole} /></Field>
    <Button disabled={!number}>Отправить на проверку</Button>
  </form></Panel></>;
}
const ownerPlaces = (workspace: Workspace) => workspace.places.filter(place => place.state === "active" && place.role === roles[0]);
export function Invite({ workspace, update }: { workspace: Workspace; update: Update }) {
  const [id, setId] = useState("");
  const [copied, setCopied] = useState(false);
  const url = id ? new URL(`#/join/${id}`, location.href).href : "";
  return <><Page title="Пригласить жильца" back="/places" /><Panel title="Ссылка-приглашение">
    {!ownerPlaces(workspace).length ? <p>Приглашения доступны собственнику подтверждённого помещения.</p> : <>
      <p>После принятия приглашения выберите помещение и роль жильца.</p>
      {url ? <><Field label="Ссылка"><Input readOnly value={url} onFocus={e => e.currentTarget.select()} /></Field>
        <div className="actions">{navigator.clipboard && <Button onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true)).catch(() => setCopied(false))}><Copy size={16} /> {copied ? "Скопировано" : "Копировать"}</Button>}
          <LinkButton to={`/join/${id}`}>Открыть приглашение</LinkButton></div></> :
        <Button onClick={() => {
          const nextId = newId();
          update(p => ({ ...p, grants: [...p.grants, { id: nextId, place: "", role: "", name: "", invite: true }] }), "Приглашение создано");
          setId(nextId);
        }}>Создать приглашение</Button>}
    </>}
  </Panel></>;
}
export function Join({ id, workspace, update }: { id: string; workspace: Workspace; update: Update }) {
  const grant = workspace.grants.find(item => item.id === id && item.invite);
  return <><Page title="Приглашение жильца" back="/places" /><Panel>
    {!grant ? <p>Ссылка недействительна или приглашение отозвано.</p> : grant.name ? <><p>Приглашение уже принято. Собственник может привязать жильца к помещению.</p><LinkButton to="/bind">Привязать жильца</LinkButton></> :
      <form onSubmit={e => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
        if (!name) return;
        update(p => ({ ...p, grants: p.grants.map(item => item.id === id ? { ...item, name } : item) }), "Приглашение принято");
      }}>
        <Field label="Имя приглашённого жильца"><Input name="name" required maxLength={120} /></Field><Button>Принять приглашение</Button>
      </form>}
  </Panel></>;
}
export function Bind({ workspace, update }: { workspace: Workspace; update: Update }) {
  const [guest, setGuest] = useState("");
  const [place, setPlace] = useState("");
  const [role, setRole] = useState("");
  const people = workspace.grants.filter(item => item.invite && item.name);
  const places = ownerPlaces(workspace);
  return <><Page title="Привязать жильца к помещению" back="/places" /><Panel>
    {!people.length || !places.length ? <><p>Для привязки нужны подтверждённое помещение и принятое приглашение.</p><LinkButton to="/invite">Пригласить жильца</LinkButton></> :
      <form onSubmit={e => {
        e.preventDefault();
        update(p => ({ ...p, grants: p.grants.map(item => item.id === guest ? { ...item, place, role, invite: false } : item) }), "Жилец привязан");
        location.hash = "/accesses";
      }}>
        <Field label="Приглашённый жилец"><Select options={people.map(item => ({ id: item.id, label: item.name }))} value={guest} onChange={setGuest} /></Field>
        <Field label="Помещение"><Select options={places} value={place} onChange={setPlace} /></Field>
        <Field label="Роль"><Select options={roles.slice(1)} value={role} onChange={setRole} /></Field>
        <Button>Привязать жильца</Button>
      </form>}
  </Panel></>;
}
function Accesses({ workspace, update }: { workspace: Workspace; update: Update }) {
  const [confirm, setConfirm] = useState("");
  return <section className="stack" aria-labelledby="resident-accesses">
    <header className="access-heading">
      <h2 id="resident-accesses" tabIndex={-1}>Доступы жильцов</h2>
      <div className="actions">
        <LinkButton primary to="/invite"><MailPlus size={17} aria-hidden="true" /> Пригласить жильца</LinkButton>
        <LinkButton primary to="/bind"><Link2 size={17} aria-hidden="true" /> Привязать к помещению</LinkButton>
      </div>
    </header>
    <Panel>
      {!workspace.grants.length && <Empty>Нет доступов и активных приглашений.</Empty>}
      {workspace.grants.map(item => <div className="access-row" key={item.id}>
        <div><strong>{item.name || "Ссылка-приглашение"}</strong><p className="muted">{item.invite ? item.name ? "Ожидает привязки" : "Ожидает принятия" : `${workspace.places.find(place => place.id === item.place)?.label} · ${item.role}`}</p></div>
        {confirm === item.id ? <div className="actions"><Button variant="destructive" size="sm" onClick={() => {
          update(p => ({ ...p, grants: p.grants.filter(grant => grant.id !== item.id), tickets: p.tickets.map(ticket => ({ ...ticket, shared: ticket.shared.filter(id => id !== item.id) })) }), "Доступ отозван");
          setConfirm("");
        }}>Подтвердить отзыв</Button><Button variant="ghost" size="sm" onClick={() => setConfirm("")}>Отменить</Button></div>
          : <Button size="sm" variant="outline" onClick={() => setConfirm(item.id)}>Отозвать</Button>}
      </div>)}
    </Panel>
  </section>;
}

export function Demo({ workspace, update }: { workspace: Workspace; update: Update }) {
  const [ticketId, setTicketId] = useState("");
  const [appId, setAppId] = useState("");
  const tickets = workspace.tickets.filter(item => item.number && !["closed", "canceled", "rejected"].includes(item.state));
  const apps = workspace.applications.filter(item => item.number && !["closed", "canceled", "rejected"].includes(item.state));
  function review(status: Profile["status"]) {
    update(p => !p.profile ? p : ({ ...p, profile: p.profile.status === "active" ?
      { ...p.profile, ...(status === "active" ? p.profile.correction : {}), correction: undefined } :
      { ...p.profile, status }, notices: [makeNotice("Решение по анкете", profileStatus[status], "/profile"), ...p.notices] }), "Решение ОСИ сохранено");
  }
  return <><Page title="Демо-события" back="/profile" /><Panel title="Решение ОСИ по анкете">
    {workspace.profile && (workspace.profile.status !== "active" || workspace.profile.correction) ?
      <div className="actions"><Button onClick={() => review("active")}>Подтвердить анкету</Button>
        {workspace.profile.status !== "active" && <Button variant="outline" onClick={() => review("clarification")}>Запросить уточнение</Button>}
        <Button variant="outline" onClick={() => review("rejected")}>Отклонить</Button></div> :
      <p className="muted">Нет анкеты или исправления на проверке.</p>}
    {workspace.places.filter(place => place.state === "pending").map(place => <div key={place.id} className="access-row"><span>{place.label}</span><Button size="sm" onClick={() => {
      update(p => ({ ...p, places: p.places.map(item => item.id === place.id ? { ...item, state: "active" } : item),
        notices: [makeNotice("Помещение подтверждено", place.label, "/places"), ...p.notices] }), "Помещение подтверждено");
    }}>Подтвердить помещение</Button></div>)}
  </Panel><Panel title="Ответ по обращению">
    <Field label="Обращение"><Select options={tickets.map(item => ({ id: item.id, label: `${item.number} · ${item.text}` }))} value={ticketId} onChange={setTicketId} /></Field>
    <div className="actions">{([
      ["in_work", "Принять в работу", "Обращение приняли в работу."],
      ["on_hold", "Приостановить", "ОСИ приостановила работы до получения материалов."],
      ["clarification", "Запросить детали", "Уточните, пожалуйста, место и когда возникла проблема."],
      ["result", "Передать результат", "Работы выполнены. Проверьте результат и подтвердите обращение."],
      ["rejected", "Отклонить обращение", "ОСИ отклонила обращение."],
      ["canceled", "Согласовать отмену обращения", "ОСИ согласовала отмену обращения."],
    ] as const).map(([state, label, text]) => <Button key={state} variant="outline" disabled={!ticketId || (state === "canceled" && !tickets.find(item => item.id === ticketId)?.cancelRequested)} onClick={() => {
      update(p => ({ ...p, tickets: p.tickets.map(item => item.id === ticketId ? { ...item, state, thread: [...item.thread, entry(text, "ОСИ")],
        ...(state === "result" ? { report: "Исполнитель проверил место и устранил проблему." } : {}) } : item),
      notices: p.modes.statuses === "off" ? p.notices : [makeNotice(label, text, `/request/${ticketId}`), ...p.notices] }), text);
      if (state === "rejected" || state === "canceled") setTicketId("");
    }}>{label}</Button>)}</div>
  </Panel><Panel title="Ответ по заявке">
    <Field label="Заявка"><Select options={apps.map(item => ({ id: item.id, label: `${item.number} · ${item.kind}` }))} value={appId} onChange={setAppId} /></Field>
    <div className="actions">{([
      ["accepted", "Принять заявку", "Заявку принял дежурный."],
      ["clarification", "Запросить уточнение", "Подтвердите сведения в заявке."],
      ["opened", "Зафиксировать выполнение", "Охрана зафиксировала выполнение заявки."],
      ["canceled", "Согласовать отмену", "Охрана согласовала отмену заявки."],
      ["rejected", "Отклонить заявку", "ОСИ отклонила заявку."],
    ] as const).map(([state, label, text]) => <Button key={state} variant="outline" disabled={!appId || (state === "canceled" && !apps.find(item => item.id === appId)?.cancelRequested)} onClick={() => {
      const cleaning = apps.find(item => item.id === appId)?.kind === cleaningKind;
      const cleaningReplies: Partial<Record<typeof state, string>> = {
        accepted: "Заявку приняли в работу.", opened: "Уборка выполнена.", canceled: "ОСИ согласовала отмену заявки.",
      };
      const message = cleaning ? cleaningReplies[state] ?? text : text;
      update(p => ({ ...p, applications: p.applications.map(item => item.id === appId ? { ...item, state, thread: [...item.thread, entry(message, cleaning || state === "rejected" ? "ОСИ" : "Охрана")] } : item),
        notices: [makeNotice(label, message, `/application/${appId}`), ...p.notices] }), message);
      if (state === "rejected" || state === "canceled") setAppId("");
    }}>{label}</Button>)}</div>
  </Panel></>;
}
