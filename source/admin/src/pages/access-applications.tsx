import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { Alert, Space } from "../display-ui";
import { CalendarInput, Input, Select } from "../forms-ui";
import { apiFetch } from "../lib/api";
import { formatDateTime } from "../lib/format-date";
import { CardDrawer } from "./card-drawer";

const base = "/v1/access-applications";
const kinds: Record<string, string> = {
  gate_opening: "Открытие шлагбаума", permanent_vehicle: "Постоянный проезд",
  entrance_pass: "Пропуск в подъезд",
  cleaning: "Клининг", parking_access: "Доступ на паркинг",
};
const states: Record<string, string> = {
  new: "Новая", in_work: "В работе", need_clarification: "Нужно уточнение",
  awaiting_confirmation: "Ожидает подтверждения", rework: "На доработке",
  closed: "Закрыта", canceled: "Отменена", rejected: "Отказано",
};
const actionNames: Record<string, string> = {
  message: "Написать", clarify: "Запросить уточнение", answer: "Ответить на уточнение",
  result: "Передать результат", confirm: "Подтвердить выполнение", return: "Вернуть на доработку",
  cancel: "Отменить заявку", request_cancel: "Запросить отмену", decline_cancel: "Отклонить отмену",
  reject: "Отказать",
  admin_close: "Закрыть после проверки",
};
interface Application {
  id: string; number: string; kind: string; state: string;
  target_building_name?: string | null;
  variant_name?: string | null; applicant_comment?: string | null;
  barrier_name?: string | null; reaction_due_at?: string | null; processing_due_at?: string | null;
}
interface Card extends Application {
  version: number; can_accept: boolean; plate_number?: string; track_url?: string;
  can_reassign?: boolean;
  expected_arrival_at?: string; files: { id: string; filename: string; status: string }[];
  recipient_name?: string | null; entrance?: string | null;
  actions: string[]; messages: { id: string; author_name: string; text: string; created_at: string;
    gate_outcome?: string | null; gate_opened_at?: string | null }[];
}
interface Queue { items: Application[]; has_more: boolean }

export function AccessApplicationsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [archive, setArchive] = useState(false);
  const [page, setPage] = useState(0);
  const [queue, setQueue] = useState<Queue>({ items: [], has_more: false });
  const [card, setCard] = useState<Card>();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [cardError, setCardError] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [action, setAction] = useState("");
  const [assignees, setAssignees] = useState<{ id: string; full_name: string }[]>();
  const [assignee, setAssignee] = useState("");
  const [body, setBody] = useState("");
  const [gateOutcome, setGateOutcome] = useState("");
  const [gateOpenedAt, setGateOpenedAt] = useState("");
  useEffect(() => {
    let live = true;
    setBusy(true);
    setError("");
    setQueue({ items: [], has_more: false });
    void apiFetch<Queue>(base, { query: { archive: String(archive), page: String(page) } })
      .then(data => { if (live) setQueue(data); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : "Ошибка загрузки"); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [archive, page, refresh]);
  useEffect(() => {
    let live = true;
    setCard(undefined);
    setFileUrl("");
    setCardError("");
    setAction("");
    setBody("");
    setAssignees(undefined);
    setAssignee("");
    setGateOutcome("");
    setGateOpenedAt("");
    if (id) void apiFetch<Card>(`${base}/${encodeURIComponent(id)}`)
      .then(data => { if (live) setCard(data); })
      .catch(e => { if (live) setCardError(e instanceof Error ? e.message : "Заявка недоступна"); });
    return () => { live = false; };
  }, [id, refresh]);

  async function accept() {
    if (!card || saving) return;
    setSaving(true);
    try {
      await apiFetch(`${base}/${card.id}/accept`, { method: "POST", body: { expected_version: card.version } });
      setRefresh(value => value + 1);
    } catch (e) { setCardError(e instanceof Error ? e.message : "Не удалось принять заявку"); }
    finally { setSaving(false); }
  }
  async function applyAction() {
    if (!card || !action || saving) return;
    setSaving(true);
    setCardError("");
    try {
      await apiFetch(`${base}/${card.id}/${action === "reassign" ? "reassign" : "actions"}`, {
        method: "POST", idempotencyKey: crypto.randomUUID(),
        body: action === "reassign"
          ? { reason: body, person_id: assignee, expected_version: card.version }
          : { action, text: body, expected_version: card.version, ...(action === "result" && card.kind === "gate_opening"
            ? { gate_outcome: gateOutcome, gate_opened_at: gateOpenedAt ? `${gateOpenedAt}:00+05:00` : undefined } : {}) },
      });
      setRefresh(value => value + 1);
    } catch (e) { setCardError(e instanceof Error ? e.message : "Не удалось обновить заявку"); }
    finally { setSaving(false); }
  }

  return <PageLayout title="Заявки" filters={
    <Select aria-label="Список заявок" value={archive ? "archive" : "active"}
      onChange={v => { setArchive(v === "archive"); setPage(0); }}
      options={[{ value: "active", label: "Активные" }, { value: "archive", label: "Архив" }]} />
  }>
    {error && <Alert type="error" message={error} />}
    <ConfigurableTable<Application> rowKey="id" loading={busy} dataSource={queue.items}
      columns={[
        { title: "Номер", dataIndex: "number", render: (number: string, row: Application) => <Link to={`/access-applications/${row.id}`}>{number}</Link> },
        { title: "Вид", dataIndex: "kind", render: (kind: string, row) => row.variant_name ?? kinds[kind] ?? kind },
        { title: "Состояние", dataIndex: "state", render: (state: string) => states[state] ?? state },
        { title: "Срок", dataIndex: "processing_due_at", render: (_, row) => {
          const date = row.processing_due_at ?? row.reaction_due_at;
          return date ? formatDateTime(date) : "—";
        } },
      ]} />
    <Space wrap>
      {page > 0 && <Button onClick={() => setPage(value => value - 1)}>Назад</Button>}
      {queue.has_more && <Button onClick={() => setPage(value => value + 1)}>Далее</Button>}
    </Space>
    <CardDrawer open={!!id} title={card ? `Заявка ${card.number}` : "Заявка"} onClose={() => navigate("/access-applications")}
      footer={close => <Space wrap>
        <Button onClick={close}>Закрыть</Button>
        {card?.can_accept && <Button type="primary" loading={saving} onClick={() => void accept()}>Принять в работу</Button>}
        {card?.can_reassign && <Button onClick={() => {
          setAction("reassign"); setBody("");
          void apiFetch<{ items: { id: string; full_name: string }[] }>(`${base}/${card.id}/assignees`)
            .then(value => setAssignees(value.items))
            .catch(e => setCardError(e instanceof Error ? e.message : "Список сотрудников недоступен"));
        }}>Переназначить</Button>}
      </Space>}>
      {cardError && <Alert type="error" message={cardError} />}
      {card && <>
        <dl>
          <dt>Вид</dt><dd>{card.variant_name ?? kinds[card.kind] ?? card.kind}</dd>
          <dt>Состояние</dt><dd>{states[card.state] ?? card.state}</dd>
          {card.target_building_name && <><dt>Здание</dt><dd>{card.target_building_name}</dd></>}
          {card.applicant_comment && <><dt>Комментарий</dt><dd>{card.applicant_comment}</dd></>}
          {card.barrier_name && <><dt>{card.variant_name ? "Ограждение" : "Шлагбаум"}</dt><dd>{card.barrier_name}</dd></>}
          {card.plate_number && <><dt>Госномер</dt><dd>{card.plate_number}</dd></>}
          {card.recipient_name && <><dt>Получатель</dt><dd>{card.recipient_name}</dd></>}
          {card.entrance && <><dt>Подъезд</dt><dd>{card.entrance}</dd></>}
          {card.expected_arrival_at && <><dt>Ожидаемый приезд</dt><dd>{formatDateTime(card.expected_arrival_at)}</dd></>}
          {card.processing_due_at && <><dt>Срок обработки</dt><dd>{formatDateTime(card.processing_due_at)}</dd></>}
          {card.reaction_due_at && card.reaction_due_at !== card.processing_due_at && <><dt>Срок реакции</dt><dd>{formatDateTime(card.reaction_due_at)}</dd></>}
          {card.track_url && /^https?:\/\//i.test(card.track_url) && <><dt>Трек</dt>
            <dd><a href={card.track_url} target="_blank" rel="noreferrer">Открыть трек</a></dd></>}
        </dl>
        {card.files.map(file => <Button key={file.id} disabled={file.status !== "complete"} onClick={() => {
          void apiFetch<{ url: string }>(`/v1/files/${file.id}/url`)
            .then(result => setFileUrl(result.url))
            .catch(e => setCardError(e instanceof Error ? e.message : "Файл недоступен"));
        }}>{file.filename}</Button>)}
        {fileUrl && <a href={fileUrl} target="_blank" rel="noreferrer">Открыть файл</a>}
        {!!card.messages?.length && <section aria-label="Переписка">
          <h3>Переписка</h3>
          {card.messages.map(item => <article key={item.id}>
            <strong>{item.author_name}</strong> · {formatDateTime(item.created_at)}
            {item.gate_opened_at && <p>Шлагбаум открыт {formatDateTime(item.gate_opened_at)}</p>}
            {item.gate_outcome === "not_opened" && <p>Шлагбаум не открыт</p>}
            <p>{item.text}</p>
          </article>)}
        </section>}
        {(!!card.actions?.length || action === "reassign") && <section aria-label="Действия с заявкой">
          <Space wrap>
            {action === "reassign" ? <Select aria-label="Новый исполнитель" value={assignee || undefined} onChange={setAssignee}
              options={assignees?.map(person => ({ value: person.id, label: person.full_name })) ?? []} /> :
            <Select aria-label="Действие с заявкой" value={action || undefined} onChange={setAction}
              options={card.actions.map(value => ({ value, label: actionNames[value] ?? value }))} />
            }
            {action === "result" && card.kind === "gate_opening" && <>
              <Select aria-label="Результат открытия" value={gateOutcome || undefined} onChange={setGateOutcome}
                options={[{value:"opened", label:"Открыт"}, {value:"not_opened", label:"Не открыт"}]} />
              {gateOutcome === "opened" && <CalendarInput showTime aria-label="Время открытия по Алматы"
                value={gateOpenedAt} onChange={setGateOpenedAt} />}
            </>}
            {action && <Input.TextArea aria-label="Сообщение или причина" value={body}
              onChange={e => setBody(e.target.value)} maxLength={10000} />}
            {action && <Button loading={saving} disabled={(!body.trim() && action !== "confirm" && action !== "cancel" &&
              !(action === "result" && card.kind === "gate_opening" && gateOutcome === "opened")) ||
              (action === "reassign" && !assignee) ||
              (action === "result" && card.kind === "gate_opening" && (!gateOutcome || (gateOutcome === "opened" && !gateOpenedAt)))}
              onClick={() => void applyAction()}>{action === "reassign" ? "Сохранить назначение" : actionNames[action] ?? action}</Button>}
          </Space>
        </section>}
      </>}
    </CardDrawer>
  </PageLayout>;
}
