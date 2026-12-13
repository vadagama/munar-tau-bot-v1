import { useState } from "react";
import { Bell, FileText } from "lucide-react";
import { newId, dateLabel, type Attachment, type Workspace } from "./model";
import { Button, Empty, Field, Files, Input, LinkButton, MessageForm, Page, Panel, Row, Textarea, type Update } from "./ui";

export function Notices({ workspace, update }: { workspace: Workspace; update: Update }) {
  return <><Page title={workspace.language === "kk" ? "Хабарландырулар" : "Уведомления"}
    action={workspace.notices.some(item => !item.read) && <Button variant="outline" onClick={() => update(p => ({ ...p, notices: p.notices.map(item => ({ ...item, read: true })) }))}>Прочитать все</Button>} />
    <div className="list">{workspace.notices.length ? workspace.notices.map(item =>
      <Row key={item.id} to={item.path} title={item.title} meta={`${item.detail} · ${dateLabel(item.at, workspace.language)}`} status={item.read ? undefined : "Новое"} icon={<Bell size={18} />}
        onOpen={() => update(p => ({ ...p, notices: p.notices.map(notice => notice.id === item.id ? { ...notice, read: true } : notice) }))} />) : <Empty>Уведомлений пока нет.</Empty>}</div>
  </>;
}

const content: Record<string, { title: string; section: string; body: string; document?: string }> = {
  publication: {
    title: "Уборка двора в выходные", section: "Объявление ОСИ",
    body: "В субботу с 10:00 до 13:00 приведём в порядок дорожки и площадки возле домов 7 и 12. Просим освободить проход вдоль ограждения.",
  },
  financial: {
    title: "Отчёт ОСИ за ноябрь", section: "Финансовый отчёт",
    body: "Поступления по взносам · 3 480 000 ₸\nРасходы на обслуживание · 2 910 000 ₸\nОстаток за период · 570 000 ₸",
    document: "Отчёт за ноябрь.txt",
  },
  document: {
    title: "Правила пользования паркингом", section: "Документы ОСИ",
    body: "При въезде дождитесь полного открытия ограждения. Паркуйтесь только на разрешённом месте. Для гостевого проезда оформите заявку на открытие ограждения.",
    document: "Правила пользования паркингом.txt",
  },
  incident: {
    title: "Временное отключение воды", section: "Инцидент · В работе",
    body: "Дом 12, подъезды 1 и 2. Холодная вода временно отключена для ремонта соединения в подвале. Следующее обновление ожидается к 16:30.",
  },
  plans: {
    title: "План работ на декабрь", section: "Опубликованный план",
    body: "Проверка освещения подъездов и дворов · 14–17 декабря\nОсмотр ливневых решёток · 18 декабря\nРегулировка доводчиков в домах 4 и 7 · 21 декабря",
    document: "План работ на декабрь.txt",
  },
};
export function CommunityContent({ page }: { page: string }) {
  const item = content[page];
  if (!item) return null;
  return <><Page title={item.title} detail={item.section} back="/notices" /><Panel>
    <p className="body-text">{item.body}</p>
    {item.document && <a className="file-link" href={`data:text/plain;charset=utf-8,${encodeURIComponent(item.body)}`} download={item.document}><FileText size={16} />{item.document}</a>}
    {page === "financial" && <LinkButton to="/document">Открыть документы ОСИ</LinkButton>}
  </Panel></>;
}

export function Poll({ workspace, update }: { workspace: Workspace; update: Update }) {
  const options = ["У детской площадки", "У парковки", "Вдоль главной дорожки"];
  const [choice, setChoice] = useState(workspace.vote?.[0] ?? "");
  return <><Page title="Освещение двора" detail="Информационный опрос ОСИ" back="/notices" /><Panel title="Где освещение нужно в первую очередь?">
    <form onSubmit={e => { e.preventDefault(); if (choice) update(p => ({ ...p, vote: [choice] }), "Голос сохранён"); }}>
      {options.map(option => <label className="check" key={option}><input type="radio" name="vote" checked={choice === option} onChange={() => setChoice(option)} required />{option}</label>)}
      <Button disabled={!choice || choice === workspace.vote?.[0]}>{workspace.vote ? "Изменить голос" : "Проголосовать"}</Button>
      {workspace.vote && <p className="muted">Ваш голос · {workspace.vote[0]}</p>}
    </form>
  </Panel></>;
}

export function Initiatives({ route, workspace, update }: { route?: string; workspace: Workspace; update: Update }) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const idea = workspace.initiatives.find(item => item.id === route);
  if (route === "new") return <><Page title="Новая инициатива" back="/initiatives" /><Panel><form onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const text = String(form.get("text") ?? "").trim();
    const houses = form.getAll("house").map(String);
    if (!title || !text) return;
    const id = newId();
    update(p => ({ ...p, initiatives: [...p.initiatives, { id, title, text, files, houses }] }), "Инициатива отправлена на модерацию");
    location.hash = `/initiatives/${id}`;
  }}>
    <Field label="Название"><Input required name="title" maxLength={120} /></Field>
    <Field label="Предложение"><Textarea required name="text" maxLength={3000} /></Field>
    <fieldset><legend>Кого касается</legend>{["Весь ЖК", "Дом 4", "Дом 7", "Дом 12", "Дом 19"].map(house =>
      <label className="check" key={house}><input type="checkbox" name="house" value={house} />{house}</label>)}</fieldset>
    <Files items={files} change={setFiles} accept="image/*" /><Button>Отправить на модерацию</Button>
  </form></Panel></>;
  if (idea) return <><Page title={idea.title} detail="На модерации" back="/initiatives" /><Panel title="Предложение">
    <p>{idea.text}</p><p className="muted">{idea.houses.length ? idea.houses.join(", ") : "Весь ЖК"}</p>
    <Files items={idea.files} change={next => update(p => ({ ...p, initiatives: p.initiatives.map(item => item.id === idea.id ? { ...item, files: next } : item) }), "Материалы сохранены")} accept="image/*" />
  </Panel></>;
  if (route === "moderation") return <><Page title="Решения модерации" back="/initiatives" /><Panel title="Скрытый комментарий">
    <p>Комментарий скрыт модератором. Причина · обсуждение не относится к инициативе.</p>
    {workspace.moderationAppeal ? <p>Оспаривание отправлено · {workspace.moderationAppeal}</p> :
      <MessageForm label="Почему решение следует пересмотреть" submit="Оспорить решение" onSend={text => update(p => ({ ...p, moderationAppeal: text }), "Оспаривание отправлено")} />}
  </Panel></>;
  return <><Page title="Инициативы" back="/notices" action={<LinkButton to="/initiatives/new" primary>Предложить инициативу</LinkButton>} />
    <Panel title="Озеленение двора"><p>Добавить теневыносливые кустарники вдоль дорожки к дому 12.</p>
      <p className="muted">Поддержали · {12 + Number(Boolean(workspace.supported))}</p>
      <Button variant="outline" onClick={() => update(p => ({ ...p, supported: !p.supported }), workspace.supported ? "Поддержка отозвана" : "Инициатива поддержана")}>{workspace.supported ? "Отозвать поддержку" : "Поддержать"}</Button>
    </Panel><Panel title="Комментарии">
      {workspace.ideaComments?.length ? <ul>{workspace.ideaComments.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p className="muted">Комментариев пока нет.</p>}
      <MessageForm label="Комментарий" onSend={text => update(p => ({ ...p, ideaComments: [...p.ideaComments ?? [], text] }), "Комментарий добавлен")} />
    </Panel>
    <div className="list">{workspace.initiatives.map(item => <Row key={item.id} title={item.title} status="На модерации" to={`/initiatives/${item.id}`} />)}
      <Row to="/initiatives/moderation" title="Решения модерации" /></div>
  </>;
}
