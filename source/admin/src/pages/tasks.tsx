import { formatDateTime } from "../lib/format-date";
import { Alert, Space, Tag, Typography } from "../display-ui";
import { useSearchParams } from "react-router-dom";
import { PageSearch } from "../components/page-controls";
import { ListFilters } from "../components/list-filters";
import { DeadlineInput } from "../components/deadline-input";
import { ProcessOverview, ProcessActions } from "../components/process-card";
import { taskGuidance, processActionHint } from "../components/process-guidance";
import { DetailSection } from "../components/detail-section";
import { DocumentObligationSummary } from "./document-obligation-summary";
import { ConfigurableTable } from "../components/configurable-table";
import type { TableColumnsType } from "../interactive-ui";
import { taskAssigneeOptions } from "./task-assignees";
import { PageLayout } from "../components/page-layout";
import { usePageRefresh } from "../lib/use-page-refresh";
import { isVersionConflict, VERSION_CONFLICT_MESSAGE } from "./version-conflict";
import { ActionPanel } from "./action-panel";
import { TaskProblems } from "./task-problems";
import { TaskReportForm } from "./task-report";
import { TASK_ACTION_ICONS } from "./task-action-icons";
import { ClarificationQuestionField } from "./clarification-question-field";
import { taskInstruction } from "./task-instruction";
import { TaskMilestones } from "./task-milestones";
import { useRequestConversation } from "./request-conversation";
import { BoardView, ViewToggle, useBoardView } from "./board";
import { CardDrawer } from "./card-drawer";
import { useCallback, useEffect, useRef, useState } from "react";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { Checkbox, Form, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { ApiClientError, apiFetch } from "../lib/api";
import { useCabinetIdentity } from "../lib/identity";
import {
  TASK_ACTION_TEXT,
  TASK_STATE_TEXT,
} from "../../../core/src/locales/tasks";
type Row = Record<string, unknown>;
interface Task extends Row {
  id: string;
  number: string;
  title: string;
  instruction: string;
  state: string;
  version: number;
  due_at: string;
  created_at?: string;
  linked_request?: { id: string; number: string } | null;
  request_id: string;
  can_manage?: boolean;
  can_approve?: boolean;
  can_execute?: boolean;
  can_ask_clarification?: boolean;
  assignee_person_id?: string | null;
  assignee_name?: string | null;
  log?: Row[];
  delivery_failures?: {id:string;last_error:string;followup_state:string}[];
}
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Ошибка запроса";
const required = [{ required: true, message: "Заполните поле" }];
// Колонки доски — состояния задания в порядке жизненного цикла (docs/request-lifecycle.md §5).
const BOARD_COLUMNS = Object.entries(TASK_STATE_TEXT).map(([value, label]) => ({
  value,
  label: label.ru,
}));
const TASK_DONE_STATES = ["accepted_admin", "canceled"];
const overdue = (t: Task) =>
  new Date(t.due_at).getTime() < Date.now() &&
  !TASK_DONE_STATES.includes(t.state);

export function TasksPage({ mine = false }: { mine?: boolean } = {}) {
  const [entityQuery, setEntityQuery] = useSearchParams();
  const { identity, roles } = useCabinetIdentity();
  const [view, setView] = useBoardView("view.tasks");
  const manager = roles.some((r) =>
    ["chairman", "administrator", "deputy"].includes(r)
  );
  const [search, setSearch] = useState("");
  // Состояние, исполнитель и период создания можно задать ссылкой вида
  // /tasks?state=on_review&assignee=<person_id|unassigned>&from=2026-10-20&to=2026-10-26
  // (детализация графиков главной).
  const [stateFilter, setStateFilter] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("state") ?? undefined);
  const [assigneeFilter, setAssigneeFilter] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("assignee") ?? undefined);
  const [from, setFrom] = useState(() => new URLSearchParams(window.location.search).get("from") ?? "");
  const [to, setTo] = useState(() => new URLSearchParams(window.location.search).get("to") ?? "");
  const [rows, setRows] = useState<Task[]>([]),
    [card, setCard] = useState<Task | null>(null);
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [requests, setRequests] = useState<Row[]>([]),
    [people, setPeople] = useState<Row[]>([]);
  const [preparingCreation, setPreparingCreation] = useState(false);
  const [creating, setCreating] = useState(false),
    [action, setAction] = useState<string | null>(null),
    [reporting, setReporting] = useState(false);
  const [replacements, setReplacements] = useState<Row[]>([]);
  const [actionLoading, setActionLoading] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDirty, setReportDirty] = useState(false);
  const [works, setWorks] = useState<Row[]>([]);
  const linkedRequestId = card?.linked_request?.id;
  const personId = identity?.me.person.id;
  const [requestSnapshot, setRequestSnapshot] = useState<{ requestId: string; personId?: string; data?: Row; error?: string }>();
  const linkedRequestEpoch = useRef(0);
  const linkedRequest = requestSnapshot?.requestId === linkedRequestId && requestSnapshot?.personId === personId ? requestSnapshot : undefined;
  const loadLinkedRequest = useCallback(async () => {
    if (!linkedRequestId || !personId) return;
    const epoch = ++linkedRequestEpoch.current;
    try {
      const data = await apiFetch<Row>(`/v1/requests/${linkedRequestId}`);
      if (epoch === linkedRequestEpoch.current) setRequestSnapshot({ requestId: linkedRequestId, personId, data });
    } catch (error) {
      if (epoch !== linkedRequestEpoch.current) return;
      if (error instanceof ApiClientError && [403, 404].includes(error.status)) {
        setRequestSnapshot({ requestId: linkedRequestId, personId });
        return;
      }
      setRequestSnapshot(previous => previous?.requestId === linkedRequestId && previous.personId === personId && previous.data
        ? previous
        : { requestId: linkedRequestId, personId, error: "Не удалось загрузить обращение" });
      throw error;
    }
  }, [linkedRequestId, personId]);
  useEffect(() => {
    setRequestSnapshot(undefined);
    void loadLinkedRequest().catch(() => {});
    return () => { linkedRequestEpoch.current++; };
  }, [loadLinkedRequest]);
  const conversation = useRequestConversation(linkedRequest?.data ?? null, loadLinkedRequest, saving || reportBusy || actionLoading, personId);
  const [createForm] = Form.useForm(), [actionForm] = Form.useForm();
  const generation = useRef(0), key = useRef(crypto.randomUUID());
  const requestId = Form.useWatch("request_id", createForm);
  const commonId = Form.useWatch("common_work_id", createForm);
  async function refresh(preserveCard = false) {
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    if (!preserveCard) setCard(null);
    try {
      const result = await apiFetch<{ items: Task[] }>(mine ? "/v1/tasks?mine=1" : "/v1/tasks");
      if (current === generation.current) setRows(result.items);
    } catch (e) {
      if (current === generation.current) {
        setRows([]);
        setError(message(e));
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  usePageRefresh(() => Promise.all([refresh(true), loadLinkedRequest()]), !loading && !saving && !actionLoading && !reportBusy && !conversation.busy);
  // Сброс фильтров — только при смене действующего лица (эмуляция), не при монтировании:
  // иначе значения из ссылки (/tasks?state=…&from=…) затираются сразу после первой отрисовки.
  const previousPerson = useRef(identity?.me.person.id);
  useEffect(() => {
    if (previousPerson.current === identity?.me.person.id) return;
    previousPerson.current = identity?.me.person.id;
    setAssigneeFilter(undefined);
    setSearch("");
    setStateFilter(undefined);
    setFrom("");
    setTo("");
    setCreating(false);
    setAction(null);
    setReporting(false);
    setRequests([]);
    setPeople([]);
  }, [identity?.me.person.id]);
  useEffect(() => {
    let active = true;
    void refresh().then(() => {
      if (!active || !identity?.me.person.id) return;
      const taskId = entityQuery.get("task"), workId = entityQuery.get("common_work");
      if (!taskId && !workId) return;
      if (workId && !manager) return;
      if (entityQuery.get("entity_page") !== "1") {
        const url = new URL(window.location.href);
        url.searchParams.delete("task"); url.searchParams.delete("common_work");
        window.history.replaceState(null, "", url);
      }
      if (taskId) void open(taskId);
      else if (workId) void newTask(workId);
    });
    return () => { active = false; generation.current++; };
  }, [identity?.me.person.id, entityQuery.get("task"), entityQuery.get("common_work")]);
  useEffect(() => {
    let active = true;
    setPeople([]);
    createForm.setFieldValue("assignee_person_id", undefined);
    if (requestId || commonId) {
      void apiFetch<{ items: Row[] }>(
        commonId
          ? `/v1/common-works/${commonId}/task-assignees`
          : `/v1/requests/${requestId}/task-assignees`,
      ).then((r) => {
        if (active) setPeople(r.items);
      }).catch((e) => {
        if (active) setError(message(e));
      });
    }
    return () => {
      active = false;
    };
  }, [requestId, commonId, createForm]);
  async function open(id: string, preserveCard = false) {
    const current = ++generation.current;
    if (!preserveCard) setCard(null);
    setError(null);
    setLoading(true);
    try {
      const result = await apiFetch<Task>(`/v1/tasks/${id}`);
      if (current === generation.current) setCard(result);
    } catch (e) {
      if (current === generation.current) { setCard(null); setError(message(e)); }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  async function newTask(commonWorkId?: string) {
    if (preparingCreation) return;
    setError(null);
    setPreparingCreation(true);
    try {
      const [result, common] = await Promise.all([
        apiFetch<{ items: Row[] }>("/v1/requests"),
        apiFetch<{ items: Row[] }>("/v1/common-works"),
      ]);
      setWorks(
        common.items.filter((w) =>
          !["completed", "canceled"].includes(String(w.state))
        ),
      );
      setRequests(
        result.items.filter((r) =>
          r.can_manage &&
          !["draft", "closed", "canceled", "rejected", "awaiting_confirmation"]
            .includes(String(r.state))
        ),
      );
      createForm.resetFields();
      if (commonWorkId) {
        createForm.setFieldValue("common_work_id", commonWorkId);
      }
      key.current = crypto.randomUUID();
      setCreating(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setPreparingCreation(false);
    }
  }
  async function beginAction(value: string) {
    setError(null);
    actionForm.resetFields();
    key.current = crypto.randomUUID();
    setAction(value);
    setActionLoading(true);
    setReplacements([]);
    try {
      if (value === "replace_canceled" && card) {
        try {
          const r = await apiFetch<{ items: Row[] }>("/v1/tasks");
          setReplacements(
            r.items.filter((t) =>
              t.id !== card.id && t.request_id === card.request_id &&
              t.common_work_id === card.common_work_id && t.is_required &&
              t.state !== "canceled"
            ),
          );
        } catch (e) {
          setError(message(e));
        }
      }
      if (value === "assign" && card) {
        setPeople([]);
        try {
          setPeople(
            (await apiFetch<{ items: Row[] }>(
              card.common_work_id
                ? `/v1/common-works/${card.common_work_id}/task-assignees`
                : `/v1/requests/${card.request_id}/task-assignees`,
            )).items,
          );
        } catch (e) {
          setError(message(e));
        }
      }
    } finally { setActionLoading(false); }
  }
  async function save(values: Row) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (action === "ask_clarification" && card) {
        await apiFetch(`/v1/tasks/${card.id}/clarifications`, {
          method: "POST",
          body: { question: values.question },
          idempotencyKey: key.current,
        });
        setAction(null);
        await Promise.all([open(card.id, true), loadLinkedRequest().catch(() => undefined)]);
        return;
      }
      const body: Row = { ...values };
      if (action === "return") {
        body.reason = values.expected_result;
        if (card?.state === "accepted_admin") body.dependency_review = values.expected_result;
      }
      if (action === "suspend") body.next_action = values.reason;
      for (const date of ["due_at", "next_action_at", "rework_due_at"]) {
        if (body[date]) body[date] = new Date(String(body[date])).toISOString();
      }
      const result = creating
        ? await apiFetch<Task>("/v1/tasks", {
          method: "POST",
          body,
          idempotencyKey: key.current,
        })
        : await apiFetch<Task>(`/v1/tasks/${card!.id}/transitions`, {
          method: "POST",
          body: {
            ...body,
            action,
            version: card!.version,
            ...(["approve", "return"].includes(action ?? "")
              ? { report_version: latestReport?.version }
              : {}),
          },
          idempotencyKey: key.current,
        });
      await refresh(true);
      await open(result.id, true);
      setCreating(false);
      setAction(null);
    } catch (e) {
      setError(message(e));
      if (isVersionConflict(e) && card) {
        try {
          setCard(await apiFetch<Task>(`/v1/tasks/${card.id}`));
          setError(VERSION_CONFLICT_MESSAGE);
        } catch (refreshError) { setError(message(refreshError)); }
      }
    } finally {
      setSaving(false);
    }
  }

  const workerActions = card?.can_execute
    ? ({
      awaiting_acceptance: ["accept", "decline"],
      accepted: ["start"],
      rework: ["start"],
    } as Record<string, string[]>)[card.state] ?? []
    : [];
  if (card?.can_ask_clarification) workerActions.push("ask_clarification");
  const actionTitle = TASK_ACTION_TEXT[action ?? ""];
  const adminActions = card?.can_manage
    ? [
      ...(card.state === "created" ? ["assign"] : []),
      ...(card.state === "canceled" && card.is_required
        ? ["replace_canceled"]
        : []),
      ...(!["accepted_admin", "canceled"].includes(card.state)
        ? ["cancel"]
        : []),
      ...(["accepted", "in_progress"].includes(card.state) ? ["suspend"] : []),
      ...(card.state === "suspended" ? ["resume"] : []),
    ]
    : [];
  const reasonNeeded = action &&
    [
      "replace_canceled",
      "decline",
      "suspend",
      "resume",
      "cancel",
    ].includes(
      action,
    );
  const reports = (card?.reports as Row[]) ?? [];
  const latestReport = reports[reports.length - 1];
  const { object, description } = taskInstruction(card);
  const taskCreator = card?.log?.find(entry => entry.from_state === null)?.actor_name;
  const hasInstruction = !!description && description.toLowerCase() !== "нужно выполнить";
  const cardTitle = card ? `${card.number} — ${hasInstruction ? description : card.title}` : null;
  // API возвращает ошибки доставки от новых к старым.
  const latestDeliveryFailure = card?.delivery_failures?.[0];
  if (card?.can_manage && card.state === "on_review") {
    if (card.can_approve === true) adminActions.push("approve");
    adminActions.push("return");
  }
  if (card?.can_manage && card.state === "accepted_admin") {
    adminActions.push("return");
  }
  const assignees = new Map<string, string>();
  for (const task of rows) {
    if (task.assignee_person_id) assignees.set(task.assignee_person_id, task.assignee_name ?? "Имя не указано");
  }
  const assigneeOptions = [...assignees].map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru"));
  const query = search.trim().toLocaleLowerCase("ru");
  const fromTime = from ? Date.parse(`${from}T00:00:00+05:00`) : null;
  const toTime = to ? Date.parse(`${to}T23:59:59.999+05:00`) : null;
  const invalidPeriod = !!(from && to && from > to);
  const visibleRows = rows.filter(task => {
    const created = Date.parse(task.created_at ?? "");
    return !invalidPeriod &&
      (!query || [task.number, task.title, task.instruction].some(value => value?.toLocaleLowerCase("ru").includes(query))) &&
      (mine || !assigneeFilter || (assigneeFilter === "unassigned" ? !task.assignee_person_id : task.assignee_person_id === assigneeFilter)) &&
      (!stateFilter || task.state === stateFilter) &&
      (fromTime === null || created >= fromTime) && (toTime === null || created <= toTime);
  });
  const tableColumns: TableColumnsType<Task> = [
    {
      title: "Номер",
      key: "number", dataIndex: "number",
      render: (n: string, r: Task) => (
        <Button
          type="link"
          onClick={() => void open(r.id)}
        >
          {n}
        </Button>
      ),
    },
    {
      key: "request", title: "Обращение",
      render: (_, task) => task.linked_request
        ? <Typography.Link href={`/requests?request=${encodeURIComponent(task.linked_request.id)}`}>{task.linked_request.number}</Typography.Link>
        : "—",
    },
    { title: "Работа", key: "title", dataIndex: "title" },
    { title: "Исполнитель", key: "assignee_name", dataIndex: "assignee_name", render: (name: string | null) => name ?? "Не назначен" },
    {
      title: "Состояние",
      key: "state", dataIndex: "state",
      render: (s: string) => <Tag>{TASK_STATE_TEXT[s]?.ru ?? s}</Tag>,
    },
    {
      title: "Дата создания",
      key: "created_at", dataIndex: "created_at",
      render: (value?: string) => value ? new Date(value).toLocaleString("ru-RU", {
        timeZone: "Asia/Almaty", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit",
      }) : "—",
    },
    {
      title: "Выполнить до (Алматы)",
      key: "due_at", dataIndex: "due_at",
      render: (v: string) => formatDateTime(v),
    },
  ];
  const taskActions = card && (
          <ProcessActions primary={taskGuidance(card).primary}>
            {card.can_execute && card.state === "in_progress" && (
              <Button key="report" icon={TASK_ACTION_ICONS.report}
                onClick={() => {
                  setReportDirty(false);
                  setReporting(true);
                }}
              >
                Отправить отчёт
              </Button>
            )}
            {[...workerActions, ...adminActions].map((a) => (
              <Button
                key={a}
                icon={TASK_ACTION_ICONS[a]}
                onClick={() => void beginAction(a)}
              >
                {TASK_ACTION_TEXT[a]}
              </Button>
            ))}
          </ProcessActions>
  );
  return (
    <PageLayout title={mine ? "Мои задания" : "Задания"}
      extra={<ViewToggle kind={view} onChange={setView} />}
      actions={manager ? <Button type="primary" icon={TASK_ACTION_ICONS.create} onClick={() => void newTask()}>Создать задание</Button> : null}
      filters={<ListFilters dateLabels={["Дата создания с", "Дата создания по"]}
        search={<PageSearch aria-label="Поиск заданий" placeholder="Номер или описание" value={search}
          onChange={event => setSearch(event.target.value)} />}
        values={{ state: stateFilter, related: assigneeFilter, from, to }}
        onChange={next => { setStateFilter(next.state); setAssigneeFilter(next.related); setFrom(next.from); setTo(next.to); }}
        stateLabel="Состояние задания" stateOptions={BOARD_COLUMNS}
        relatedLabel={mine ? undefined : "Фильтр по исполнителю"} relatedOptions={[{ value: "unassigned", label: "Без исполнителя" }, ...assigneeOptions]}
      />} >

      {invalidPeriod && <Alert type="warning" showIcon message="Дата начала периода позже даты окончания" />}
      {error && !card && !creating && <Alert type="error" showIcon message={error} />}

      {view === "board" ? (
        <BoardView
          columns={BOARD_COLUMNS}
          rows={visibleRows}
          stateOf={(t) => t.state}
          onOpen={(t) => void open(t.id)}
          selectedId={card ? card.id : null}
          loading={loading}
          emptyText="Доступных заданий нет"
          renderCard={(t) => (
            <>
              <Typography.Text strong>{t.number}</Typography.Text>
              <Typography.Paragraph
                ellipsis={{ rows: 2 }}
                style={{ marginBottom: 4 }}
              >
                {t.title}
              </Typography.Paragraph>
              {!mine && <Typography.Text type="secondary" style={{ display: "block" }}>
                Исполнитель: {t.assignee_name ?? "не назначен"}
              </Typography.Text>}
              <Typography.Text
                type={overdue(t) ? "danger" : "secondary"}
                style={{ display: "block" }}
              >
                {`Выполнить до: ${formatDateTime(t.due_at)} (Алматы)`}
              </Typography.Text>
            </>
          )}
        />
      ) : (
        <ConfigurableTable<Task> storageKey="columns.tasks" onMobileRowClick={task => void open(task.id)} settingsPlacement="page"
          mobileRender={task => <div className="mobile-summary">
            <div className="mobile-summary__top"><Button type="link" onClick={() => void open(task.id)}>{task.number}</Button><Tag>{TASK_STATE_TEXT[task.state]?.ru ?? task.state}</Tag></div>
            <p className="mobile-summary__title">{task.title}</p>
            {!mine && <span className="mobile-summary__meta">{task.assignee_name ?? "Исполнитель не назначен"}</span>}
            <Typography.Text type={overdue(task) ? "danger" : "secondary"}>{overdue(task) ? "Выполнение просрочено · " : "Выполнить до · "}{new Date(task.due_at).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Typography.Text>
          </div>}
          loading={loading}
          rowKey="id"
          dataSource={visibleRows}
          locale={{ emptyText: "Доступных заданий нет" }}
          scroll={{ x: 650 }}
          columns={mine ? tableColumns.filter(column => column.key !== "assignee_name") : tableColumns}
        />
      )}
      <CardDrawer
        presentation={entityQuery.get("entity_page") === "1" ? "page" : "drawer"}
        open={!!card || creating || !!action || reporting}
        title={cardTitle ? <span className="task-card-heading" title={cardTitle}>{cardTitle}</span> : "Новое задание"}
        closeDisabled={saving || reportBusy || actionLoading || conversation.busy}
        hasUnsavedChanges={conversation.hasUnsavedChanges}
        onClose={() => {
          // Отзыв закрывает карточку окончательно: незавершённый open() её не вернёт.
          generation.current++;
          setCard(null);
          setCreating(false);
          if (entityQuery.get("entity_page") === "1") setEntityQuery({});
        }}
      >
        {error && card && !action && !creating && !reporting && <Alert role="alert" type="error" showIcon message={error} />}
        {card && (
          <div key={String(card.id)} className="process-card-content">
          {latestDeliveryFailure && (
            <Alert
              role="alert"
              aria-label="Ошибка доставки уведомления"
              type="error"
              showIcon
              message={<Space wrap><span>{latestDeliveryFailure.last_error === "BLOCKED_BY_USER"
                ? "Бот заблокирован получателем"
                : latestDeliveryFailure.last_error === "DISPATCH_FAILED"
                ? "Не удалось подготовить уведомление"
                : "Доставка не удалась"}</span>
                <Typography.Text type="secondary">{latestDeliveryFailure.followup_state === "done" ? "Связь: результат записан" : "Связь: требуется связаться"}</Typography.Text>
                <Typography.Link href="/notifications/failures">Журнал доставки</Typography.Link>
              </Space>}
            />
          )}
          {!!card.overdue_at && overdue(card) && <Alert type="warning" showIcon message={`Просрочка зафиксирована ${formatDateTime(card.overdue_at)} (Алматы)`} />}
          <ProcessOverview participantLabel="Исполнитель" participant={card.assignee_name} guidance={taskGuidance(card)} state={TASK_STATE_TEXT[card.state]?.ru}
            showWaitingFor={false}>
            {card.state === "on_review" && latestReport
              ? <Button type="link" icon={TASK_ACTION_ICONS.open_report} href="#task-reports">Перейти к отчёту</Button>
              : taskActions}
          </ProcessOverview>
          <DetailSection title="Информация о задании">
            {hasInstruction && <p className="process-card-description">{description}</p>}
            <dl className="cabinet-descriptions" style={{gridTemplateColumns:"minmax(0,1fr)"}}>
              <div>
                <dt>Дата создания:</dt>
                <dd>{card.created_at ? new Date(card.created_at).toLocaleString("ru-RU", {timeZone:"Asia/Almaty"}) : "Не указана"}</dd>
              </div>
              <div><dt>Инициатор:</dt><dd>{String(taskCreator ?? "Не указан")}</dd></div>
            </dl>
            {!!card.methodology && <Typography.Text type="secondary">
              Методичка, версия {String((card.methodology as Row).version)} · {String((card.methodology as Row).author_name)} · {new Date(String((card.methodology as Row).created_at)).toLocaleDateString("ru-RU",{timeZone:"Asia/Almaty"})}
            </Typography.Text>}
            <TaskMilestones key={`${card.id}:${personId}`} task={card}
              description={hasInstruction ? description : card.title} object={object}
              linkedRequest={linkedRequest?.data && card.linked_request
                ? { data: linkedRequest.data, reference: card.linked_request }
                : undefined}
              log={card.log ?? []} reports={reports}
              reviewActions={card.state === "on_review" ? taskActions : undefined} />
          </DetailSection>
          {roles.some(r => r !== "tech_admin") && <DocumentObligationSummary kind="task" id={String(card.id)} actRequired={card.document_required === true} />}
          <TaskProblems task={card} onSaved={() => open(card.id, true)} />
          {linkedRequestId && !linkedRequest && <DetailSection title="Переписка">Загрузка переписки…</DetailSection>}
          {linkedRequest?.error && <DetailSection title="Переписка">
            <Alert type="error" showIcon message={linkedRequest.error} />
            <Button icon={TASK_ACTION_ICONS.refresh} onClick={() => void loadLinkedRequest().catch(() => undefined)}>Повторить загрузку</Button>
          </DetailSection>}
          {conversation.section}
          </div>
        )}
      <ActionPanel
        hasUnsavedChanges={() => reportDirty}
        busy={reportBusy}
        error={error}
        description="Отчёт с доказательствами будет отправлен на проверку. Завершение исполнения не означает приёмку администратором, заместителем или председателем ОСИ."
        title="Отчёт исполнителя"
        open={reporting}
        onCancel={() => setReporting(false)}
      >
        {card && (
          <TaskReportForm
            onConflict={async () => { setCard(await apiFetch<Task>("/v1/tasks/" + card.id)); }}
            onBusyChange={setReportBusy}
            onDirtyChange={setReportDirty}
            onFilesChange={pending_files => setCard(previous =>
              previous?.id === card.id ? { ...previous, pending_files } : previous)}
            key={card.id}
            task={card}
            onSaved={async () => {
              await open(card.id, true);
              setReporting(false);
            }}
          />
        )}
      </ActionPanel>
      <ActionPanel
        form={createForm}
        full
        error={error}
        busy={saving}
        title="Новое задание"
        open={creating}
        onCancel={() => {
          if (!saving) setCreating(false);
        }}
      >
        <Form
          form={createForm}
          layout="vertical"
          onFinish={(v) => void save(v)}
          onValuesChange={() => {
            key.current = crypto.randomUUID();
          }}
          initialValues={{ is_required: true }}
        >
          <Form.Item
            name="request_id"
            label="Обращение"
            rules={commonId ? [] : required}
          >
            <Select
              showSearch
              optionFilterProp="label"
              allowClear
              onChange={() =>
                createForm.setFieldValue("common_work_id", undefined)}
              options={requests.map((r) => ({
                value: r.id,
                label: `${r.number} — ${r.description}`,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="common_work_id"
            label="Или общая работа"
            rules={requestId ? [] : required}
          >
            <Select
              allowClear
              onChange={() => createForm.setFieldValue("request_id", undefined)}
              options={works.map((w) => ({
                value: w.id,
                label: `${w.number} — ${w.title}`,
              }))}
            />
          </Form.Item>
          <Form.Item name="title" label="Объём работы" rules={required}>
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="instruction" label="Инструкция" rules={required}>
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item
            name="due_at"
            label="Срок (местное время)"
            rules={required}
          >
            <DeadlineInput />
          </Form.Item>
          <Form.Item name="assignee_person_id" label="Исполнитель">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              notFoundContent="Нет действующих сотрудников ОСИ"
              options={taskAssigneeOptions(people)}
            />
          </Form.Item>
          <Form.List name="required_evidence">
            {(fields, { add, remove }) => (
              <div className="cabinet-field">
                <Typography.Text>Доказательства по чек-листу</Typography.Text>
                {fields.map((field) => (
                  <Space key={field.key} align="baseline" wrap>
                    <Form.Item name={[field.name, "id"]} rules={required}>
                      <Input
                        placeholder="Например, фото результата"
                        aria-label="Пункт чек-листа"
                      />
                    </Form.Item>
                    <Form.Item name={[field.name, "kind"]}>
                      <Select
                        aria-label="Вид доказательства"
                        options={[{ value: "file", label: "Файл" }, {
                          value: "photo",
                          label: "Фото",
                        }]}
                        style={{ width: 100 }}
                      />
                    </Form.Item>
                    <Form.Item
                      name={[field.name, "required"]}
                      valuePropName="checked"
                    >
                      <Checkbox>Обязательно</Checkbox>
                    </Form.Item>
                    <Button icon={TASK_ACTION_ICONS.remove} onClick={() => remove(field.name)}>Убрать</Button>
                  </Space>
                ))}
                <Button className="justify-self-start" icon={TASK_ACTION_ICONS.create} onClick={() => add({ required: true })}>
                  Добавить доказательство
                </Button>
              </div>
            )}
          </Form.List>
          <Form.Item name="access_required" valuePropName="checked">
            <Checkbox disabled={!!commonId}>
              Перед началом согласовать доступ
            </Checkbox>
          </Form.Item>
          <Form.Item name="document_required" valuePropName="checked">
            <Checkbox>Для результата требуется акт</Checkbox>
          </Form.Item>
          <Form.Item name="is_required" valuePropName="checked">
            <Checkbox>Обязательно для результата обращения</Checkbox>
          </Form.Item>
          <Button style={{ position: "sticky", bottom: 0, zIndex: 1, marginBlock: token.marginSM }} htmlType="submit" type="primary" icon={TASK_ACTION_ICONS.create} loading={saving}>
            Создать
          </Button>
        </Form>
      </ActionPanel>
      <ActionPanel
        description={processActionHint("task", action)}
        form={actionForm}
        error={error}
        busy={saving || actionLoading}
        title={actionTitle ?? "Действие"}
        open={!!action}
        onCancel={() => {
          if (!saving) setAction(null);
        }}
      >
        <Form
          form={actionForm}
          layout="vertical"
          onFinish={(v) => void save(v)}
          onValuesChange={() => {
            key.current = crypto.randomUUID();
          }}
        >
          {action === "ask_clarification" && <ClarificationQuestionField />}
          {action === "assign" && (
            <Form.Item
              name="assignee_person_id"
              label="Исполнитель"
              rules={required}
            >
              <Select
                showSearch
                optionFilterProp="label"
                notFoundContent="Нет действующих сотрудников ОСИ"
                options={taskAssigneeOptions(people)}
              />
            </Form.Item>
          )}
          {action === "approve" && (
            <>
              <Form.Item
                name="result_checked"
                valuePropName="checked"
                rules={[{
                  validator: (_, v) =>
                    v
                      ? Promise.resolve()
                      : Promise.reject(new Error("Подтвердите проверку")),
                }]}
              >
                <Checkbox>Результат и чек-лист проверены</Checkbox>
              </Form.Item>
              {((latestReport?.missing_evidence as string[]) ?? []).map((
                id,
                i,
              ) => (
                <div key={id}>
                  <Form.Item
                    name={["evidence_decisions", i, "requirement_id"]}
                    initialValue={id}
                    hidden
                  >
                    <Input />
                  </Form.Item>
                  <Form.Item
                    name={["evidence_decisions", i, "reason"]}
                    label={`Решение по отсутствующему доказательству: ${id}`}
                    rules={required}
                  >
                    <Input.TextArea />
                  </Form.Item>
                </div>
              ))}
            </>
          )}
          {action === "return" && (
            <>
              <Form.Item
                name="expected_result"
                label="Ожидаемый результат исправления"
                extra={card?.state === "accepted_admin" ? "Укажите также, как возврат повлияет на зависимые задания." : undefined}
                rules={[...required, { whitespace: true, message: "Опишите ожидаемый результат исправления" }]}
              >
                <Input.TextArea />
              </Form.Item>
              <Form.Item
                name="rework_due_at"
                label="Срок исправления"
                rules={required}
              >
                <DeadlineInput />
              </Form.Item>
            </>
          )}
          {action === "replace_canceled" && (
            <>
              <Form.Item
                name="stop_checked"
                valuePropName="checked"
                rules={[{
                  validator: (_, v) =>
                    v ? Promise.resolve() : Promise.reject(
                      new Error("Подтвердите проверку остановки"),
                    ),
                }]}
              >
                <Checkbox>
                  Остановка и влияние на зависимые работы проверены
                </Checkbox>
              </Form.Item>
              {!!card?.is_required && (
                <Form.Item
                  name="replacement_task_id"
                  label="Обязательное заменяющее задание"
                  rules={required}
                >
                  <Select
                    notFoundContent="Подходящих заданий нет. Создайте замену позже."
                    options={replacements.map((t) => ({
                      value: t.id,
                      label: `${t.number} — ${t.title}`,
                    }))}
                  />
                </Form.Item>
              )}
              <Form.Item
                name="dependency_review"
                label="Влияние на уже начатые зависимые работы"
              >
                <Input.TextArea />
              </Form.Item>
            </>
          )}
          {reasonNeeded && (
            <Form.Item
              name="reason"
              label="Причина / основание"
              rules={[{required: true, whitespace: true, message: "Укажите причину / основание"}]}
            >
              <Input.TextArea />
            </Form.Item>
          )}
          {action === "suspend" && (
            <Form.Item
              name="next_action_at"
              label="Дата следующего действия"
              rules={required}
            >
              <DeadlineInput />
            </Form.Item>
          )}
          <Button style={{ position: "sticky", bottom: 0, zIndex: 1, marginBlock: token.marginSM }} htmlType="submit" type="primary" icon={action ? TASK_ACTION_ICONS[action] : TASK_ACTION_ICONS.accept} loading={saving}>
            {actionTitle ?? "Подтвердить"}
          </Button>
        </Form>
      </ActionPanel>
      {conversation.restriction}
      </CardDrawer>

    </PageLayout>
  );
}
