import { LoadingPlaceholder } from "@munar/ui";
import {
  Check, CircleCheck, ClipboardCheck, FileText, MessageSquare, RotateCcw, UserRoundCog, type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "../components/cabinet-button";
import { DateTimePresets, type DateTimePreset } from "../components/deadline-input";
import { DetailSection } from "../components/detail-section";
import { ProcessActions, ProcessOverview } from "../components/process-card";
import { Alert, Descriptions, List, Typography } from "../display-ui";
import { CalendarInput, Input, Select } from "../forms-ui";
import { Modal } from "../interactive-ui";
import { apiFetch } from "../lib/api";
import { formatDateTime } from "../lib/format-date";
import {
  accessApplicationsApi, applicationAssignee, applicationKind, applicationState, type Application,
} from "./access-application-model";
import { ActionPanel } from "./action-panel";
import { CardDrawer } from "./card-drawer";
import { FileGrid, SavedFileTile, type SavedFile } from "./publication-report-files";

const actionNames: Record<string, string> = {
  message: "Написать",
  clarify: "Запросить уточнение",
  answer: "Ответить на уточнение",
  result: "Передать результат",
  confirm: "Подтвердить выполнение",
  return: "Вернуть на доработку",
  cancel: "Отменить заявку",
  request_cancel: "Запросить отмену",
  decline_cancel: "Отклонить отмену",
  reject: "Отказать",
  admin_close: "Закрыть после проверки",
  reassign: "Переназначить",
};
const actionIcons: Record<string, LucideIcon> = {
  result: ClipboardCheck, confirm: CircleCheck, admin_close: CircleCheck, return: RotateCcw,
};
const terminalStates = new Set(["closed", "canceled", "rejected"]);

const openingTimePresets = [
  { label: "Сейчас", amount: 0, unit: "minute" },
  { label: "5 мин", amount: -5, unit: "minute" },
  { label: "10 мин", amount: -10, unit: "minute" },
  { label: "15 мин", amount: -15, unit: "minute" },
  { label: "30 мин", amount: -30, unit: "minute" },
  { label: "Час", amount: -1, unit: "hour" },
  { label: "2 часа", amount: -2, unit: "hour" },
  { label: "3 часа", amount: -3, unit: "hour" },
] satisfies readonly DateTimePreset[];

const processSteps: Record<string, { title: string; description: string; primary?: string }> = {
  draft: { title: "Заявка ещё не подана", description: "Автор заполняет форму заявки." },
  new: { title: "Ожидает принятия в работу", description: "Назначенный исполнитель проверяет сведения и принимает заявку.", primary: "accept" },
  in_work: { title: "Исполнитель обрабатывает заявку", description: "Результат обработки будет передан автору.", primary: "result" },
  need_clarification: { title: "Ожидается ответ автора", description: "Вопрос исполнителя доступен в переписке.", primary: "answer" },
  awaiting_confirmation: { title: "Результат передан автору", description: "Результат можно посмотреть в переписке.", primary: "confirm" },
  rework: { title: "Результат возвращён на доработку", description: "Замечания автора доступны в переписке.", primary: "result" },
  closed: { title: "Обработка завершена", description: "Результат доступен в переписке." },
  canceled: { title: "Заявка отменена", description: "Заявка находится в архиве." },
  rejected: { title: "В заявке отказано", description: "Причина отказа доступна в переписке." },
};

interface Card extends Application {
  version: number;
  can_accept: boolean;
  can_reassign?: boolean;
  target_building_name?: string | null;
  applicant_comment?: string | null;
  barrier_name?: string | null;
  plate_number?: string | null;
  track_url?: string | null;
  expected_arrival_at?: string | null;
  recipient_name?: string | null;
  entrance?: string | null;
  files: (Omit<SavedFile, "mime"> & { mime?: string; status: string })[];
  actions: string[];
  messages: {
    id: string; author_name: string; text: string; created_at: string; action?: string;
    gate_outcome?: string | null; gate_opened_at?: string | null;
  }[];
}

const applicationEndpoint = (id: string) => `${accessApplicationsApi}/${encodeURIComponent(id)}`;

export function AccessApplicationDrawer({ id, onChange, onClose }: {
  id: string; onChange: () => void; onClose: () => void;
}) {
  const [card, setCard] = useState<Card>();
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [operationError, setOperationError] = useState("");
  const [action, setAction] = useState("");
  const endpoint = applicationEndpoint(id);
  useEffect(() => {
    let live = true;
    void apiFetch<Card>(endpoint)
      .then(data => { if (live) setCard(data); })
      .catch(error => {
        if (live) setLoadError(error instanceof Error ? error.message : "Заявка недоступна");
      });
    return () => { live = false; };
  }, [endpoint, refresh]);

  async function save(path: string, options: { body: Record<string, unknown>; idempotencyKey?: string }) {
    if (saving) return;
    setSaving(true);
    setOperationError("");
    try {
      await apiFetch(`${endpoint}/${path}`, { method: "POST", ...options });
      setAction("");
      setCard(undefined);
      setRefresh(value => value + 1);
      onChange();
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Не удалось обновить заявку");
    } finally {
      setSaving(false);
    }
  }

  function beginAction(value: string) {
    setOperationError("");
    setAction(value);
  }

  const title = card ? `${card.number ? `${card.number} — ` : ""}${applicationKind(card)}` : "Заявка";
  const step = card && processSteps[card.state];
  const guidance = {
    title: step?.title ?? "Текущее состояние заявки",
    description: step?.description ?? "",
    waitingFor: "",
  };

  return <CardDrawer open title={<span className="task-card-heading" title={title}>{title}</span>}
    closeDisabled={saving} onClose={onClose}>
    {loadError ? <>
      <Alert role="alert" type="error" showIcon message={loadError} />
      <Button onClick={() => { setLoadError(""); setRefresh(value => value + 1); }}>Повторить загрузку</Button>
    </> : !card ? <LoadingPlaceholder label="Загрузка заявки" /> : <>
      <div className="process-card-content">
        {operationError && !action && <Alert role="alert" type="error" showIcon message={operationError} />}
        <ProcessOverview guidance={guidance} state={applicationState(card.state)} showWaitingFor={false}
          participantLabel="Исполнитель" participant={applicationAssignee(card)}
          due={terminalStates.has(card.state) ? undefined : card.reaction_due_at}
          dueLabel="Срок реакции">
          <ProcessActions primary={step?.primary === "confirm" && card.actions.includes("admin_close") ? "admin_close" : step?.primary}>
            {card.can_accept && <Button key="accept" icon={<Check aria-hidden />} loading={saving}
              onClick={() => void save("accept", { body: { expected_version: card.version } })}>Принять в работу</Button>}
            {card.actions.filter(value => value !== "message").map(value => {
              const Icon = actionIcons[value];
              return <Button key={value} icon={Icon && <Icon aria-hidden />}
                onClick={() => beginAction(value)}>{actionNames[value] ?? value}</Button>;
            })}
            {card.can_reassign && <Button key="reassign" icon={<UserRoundCog aria-hidden />}
              onClick={() => beginAction("reassign")}>Переназначить</Button>}
          </ProcessActions>
        </ProcessOverview>
        <ApplicationDetails card={card} />
        <DetailSection title="Переписка">
          <List aria-label="Сообщения заявки" dataSource={card.messages} locale={{ emptyText: "Сообщений пока нет" }}
            renderItem={item => <List.Item key={item.id} className="block">
              <List.Item.Meta title={<time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>}
                description={<>
                  <span className="italic">{item.author_name}</span>
                  {item.action === "result" && <span> · Результат</span>}
                  {item.gate_opened_at && <p className="m-0">Шлагбаум открыт {formatDateTime(item.gate_opened_at)}</p>}
                  {item.gate_outcome === "not_opened" && <p className="m-0">Шлагбаум не открыт</p>}
                  {item.text && <p className="m-0 whitespace-pre-wrap">{item.text}</p>}
                </>} />
            </List.Item>} />
          {card.actions.includes("message") && <div>
            <Button icon={<MessageSquare aria-hidden />} onClick={() => beginAction("message")}>Написать</Button>
          </div>}
        </DetailSection>
      </div>
      {action && <ApplicationActionPanel key={action} card={card} action={action} busy={saving}
        error={operationError} onSave={save} onCancel={() => { setOperationError(""); setAction(""); }} />}
    </>}
  </CardDrawer>;
}

function ApplicationDetails({ card }: { card: Card }) {
  const [preview, setPreview] = useState<{ name: string; url: string }>();
  const [fileError, setFileError] = useState(false);
  const items = [
    { label: "Дата и время регистрации", children: formatDateTime(card.submitted_at) },
    { label: "Здание", children: card.target_building_name },
    { label: card.variant_name ? "Ограждение" : "Шлагбаум", children: card.barrier_name },
    { label: "Госномер", children: card.plate_number },
    { label: "Получатель", children: card.recipient_name },
    { label: "Подъезд", children: card.entrance },
    { label: "Ожидаемый приезд (Алматы)", children: card.expected_arrival_at && formatDateTime(card.expected_arrival_at) },
    { label: "Срок реакции (Алматы)", children: terminalStates.has(card.state) && card.reaction_due_at && formatDateTime(card.reaction_due_at) },
    { label: "Трек", children: card.track_url && /^https?:\/\//i.test(card.track_url)
      ? <Typography.Link href={card.track_url} target="_blank" rel="noreferrer">Открыть трек</Typography.Link> : null },
  ].filter(item => item.children);

  return <DetailSection title="Информация о заявке">
    {card.applicant_comment && <p className="process-card-description">{card.applicant_comment}</p>}
    <Descriptions items={items} column={{ xs: 1, sm: 2 }} />
    {card.files.length > 0 && <div>
      <h4 className="m-0 text-sm font-semibold">Вложения</h4>
      {fileError && <Alert role="alert" type="error" showIcon message="Не удалось открыть файл" />}
      <FileGrid label="Вложения заявки">
        {card.files.map(file => <SavedFileTile key={file.id} file={{ ...file, mime: file.mime ?? "" }}
          path={file.status === "complete" ? `/v1/files/${encodeURIComponent(file.id)}/url` : undefined}
          status={file.status === "complete" ? undefined : "Файл недоступен"}
          onError={() => setFileError(true)}
          onPreview={url => { setFileError(false); setPreview({ name: file.filename, url }); }} />)}
      </FileGrid>
    </div>}
    <Modal open={!!preview} title={preview?.name ?? "Вложение"} onCancel={() => setPreview(undefined)} footer={null}>
      {preview && <img src={preview.url} alt={preview.name} className="mx-auto max-h-[70vh] max-w-full object-contain" />}
    </Modal>
  </DetailSection>;
}

function ApplicationActionPanel({ card, action, busy, error, onSave, onCancel }: {
  card: Card;
  action: string;
  busy: boolean;
  error: string;
  onSave: (path: string, options: { body: Record<string, unknown>; idempotencyKey: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const [assignees, setAssignees] = useState<{ id: string; full_name: string }[]>();
  const [assigneesError, setAssigneesError] = useState("");
  const [assignee, setAssignee] = useState("");
  const [text, setText] = useState("");
  const [gateOutcome, setGateOutcome] = useState("");
  const [gateOpenedAt, setGateOpenedAt] = useState("");
  const reassign = action === "reassign";
  const gateResult = action === "result" && card.kind === "gate_opening";
  const opened = gateResult && gateOutcome === "opened";
  const needsText = action !== "confirm" && action !== "cancel" && !opened;
  const title = actionNames[action] ?? action;
  const submitLabel = reassign ? "Сохранить назначение" : action === "message" ? "Отправить" : title;
  const canSave = (!needsText || !!text.trim()) && (!reassign || !!assignee) &&
    (!gateResult || (!!gateOutcome && (!opened || !!gateOpenedAt)));

  useEffect(() => {
    if (!reassign) return;
    let live = true;
    void apiFetch<{ items: { id: string; full_name: string }[] }>(`${applicationEndpoint(card.id)}/assignees`)
      .then(data => { if (live) setAssignees(data.items); })
      .catch(error => {
        if (live) setAssigneesError(error instanceof Error ? error.message : "Список сотрудников недоступен");
      });
    return () => { live = false; };
  }, [card.id, reassign]);

  return <ActionPanel open full title={title} error={error || assigneesError} busy={busy} onCancel={onCancel}
    hasUnsavedChanges={() => !!(assignee || text || gateOutcome || gateOpenedAt)}>
    <form className="flex flex-col gap-4" onSubmit={event => {
      event.preventDefault();
      if (!canSave || busy) return;
      const body = reassign ? { reason: text, person_id: assignee } : {
        action, text, ...(gateResult ? {
          gate_outcome: gateOutcome,
          gate_opened_at: opened ? `${gateOpenedAt}:00+05:00` : undefined,
        } : {}),
      };
      void onSave(reassign ? "reassign" : "actions", {
        idempotencyKey: crypto.randomUUID(), body: { ...body, expected_version: card.version },
      });
    }}>
      {reassign && <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-assignee`}>Новый исполнитель</label>
        {!assignees && !assigneesError && <LoadingPlaceholder compact label="Загрузка исполнителей" />}
        <Select id={`${fieldId}-assignee`} aria-label="Новый исполнитель"
          value={assignee || undefined} onChange={setAssignee} disabled={!assignees?.length}
          placeholder={assignees && !assignees.length ? "Нет доступных исполнителей" : "Выберите исполнителя"}
          options={assignees?.map(person => ({ value: person.id, label: person.full_name })) ?? []} />
      </div>}
      {gateResult && <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-outcome`}>Результат открытия</label>
        <Select id={`${fieldId}-outcome`} aria-label="Результат открытия" value={gateOutcome || undefined}
          onChange={value => { setGateOutcome(value); setGateOpenedAt(""); }}
          placeholder="Выберите результат" options={[{ value: "opened", label: "Открыт" }, { value: "not_opened", label: "Не открыт" }]} />
      </div>}
      {opened && <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-opened`}>Время открытия (Алматы)</label>
        <div>
          <CalendarInput id={`${fieldId}-opened`} showTime aria-label="Время открытия по Алматы"
            value={gateOpenedAt} onChange={setGateOpenedAt} />
          <DateTimePresets timeZone="Asia/Almaty" presets={openingTimePresets}
            label="Быстрый выбор времени открытия"
            onSelect={date => setGateOpenedAt(date.format("YYYY-MM-DDTHH:mm"))} />
        </div>
      </div>}
      <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-text`}>
          {reassign ? "Причина переназначения" : "Сообщение или причина"}{!needsText && " (необязательно)"}
        </label>
        <Input.TextArea id={`${fieldId}-text`} value={text} required={needsText}
          onChange={event => setText(event.target.value)} maxLength={10000} rows={3} />
      </div>
      <div>
        <Button type="primary" htmlType="submit" loading={busy} disabled={!canSave}
          icon={action === "result" ? <FileText aria-hidden /> : undefined}>{submitLabel}</Button>
      </div>
    </form>
  </ActionPanel>;
}
