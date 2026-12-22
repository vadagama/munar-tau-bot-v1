import { useCabinetIdentity } from "../lib/identity";
import { staffActionLabels } from "../../../core/src/domains/audit/staff-actions";
import { Button } from "../components/cabinet-button";
import { mergeRowBatch, readRowWindow } from "@munar/client/row-window";
import { Space, Tag, Typography, Alert } from "../display-ui";
import { ListFilter } from "lucide-react";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DatePicker, Select, Switch } from "../forms-ui";
import type { ColumnsType } from "../interactive-ui";

import { ApiClientError, apiFetch } from "@munar/client/api";
import type { AuditEntryJson, AuditListResponse } from "../lib/types";

const PAGE_SIZE = 50;

const ENTITY_LABELS = new Map(Object.entries({
  staff_assignment: "Назначения",
  access_session: "Сеансы",
  emulation_session: "Эмуляция",
  person: "Персоны",
  profile: "Профили",
  request: "Обращения",
  access_application: "Заявки",
  access_barrier: "Ограждения",
  access_application_assignment: "Назначения по заявкам",
  request_category: "Категории обращений",
  task: "Задания",
  common_work: "Общие работы",
  job_template: "Шаблоны работ",
  job_schedule: "Расписания работ",
  job_run: "Запуски работ",
  building: "Здания",
  construction_phase: "Очереди строительства",
  premises: "Помещения",
  connection: "Привязки помещений",
  registry: "Реестр",
  import_batch: "Импорт реестра",
  registration: "Регистрации",
  invite: "Приглашения",
  incident: "Инциденты",
  emergency_signal: "Срочные сигналы",
  duty_shift: "Дежурные смены",
  publication: "Публикации",
  document: "Документы",
  document_obligation: "Документальные обязательства",
  financial_obligation: "Финансовые обязанности",
  financial_rule: "Финансовые регламенты",
  poll: "Опросы",
  initiative: "Инициативы",
  moderation_action: "Решения модерации",
  moderation_appeal: "Оспаривания",
  report_export: "Экспорт отчётов",
  report_launch: "Настройки отчётности",
  notification: "Уведомления",
  notification_followup: "Повторные уведомления",
  time_rule: "Регламенты времени",
  message_template: "Шаблоны сообщений",
  assistant_settings: "Настройки AI-ассистента",
  assistant_user_config: "Доступ к AI-ассистенту",
  file_policy: "Правила обработки файлов",
  privacy_request: "Запросы на обработку данных",
}));
const ENTITY_TYPES = [...ENTITY_LABELS].map(([value, label]) => ({ value, label }));
const entityLabel = (type: string) => ENTITY_LABELS.get(type) ?? "Другая сущность";
const entityRoutes = new Map<string, [string, string]>([
  ["request", ["/requests", "request"]],
  ["task", ["/tasks", "task"]],
  ["incident", ["/incidents", "incident"]],
  ["registration", ["/registrations", "registration"]],
  ["building", ["/registry/buildings", "entity"]],
  ["premises", ["/registry/premises", "entity"]],
  ["connection", ["/registry/connections", "entity"]],
]);

function relatedObjectLink(entry: AuditEntryJson) {
  const route = entityRoutes.get(entry.entity_type);
  if (!route || !entry.entity_id || /\.(delete|deleted)$/.test(entry.action)) return null;
  const [path, key] = route;
  const query = new URLSearchParams({ [key]: entry.entity_id });
  if (key !== "registration") query.set("entity_page", "1");
  return path + "?" + query;
}

type AuditActor = { id: string; full_name: string };
const actorLabel = (entry: AuditEntryJson) => entry.actor_person_id === null
  ? "Система"
  : entry.actor_name || "Имя недоступно";

interface AuditFilter {
  entityType?: string;
  actorPersonId?: string;
  range: [string, string] | null;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Almaty" });
}

// Журнал действий (Task 7, AUD-02): фильтры entity/actor/период, курсорная
// пагинация. Область записей фильтрует сервер (председатель — всё,
// администратор — свои дома, техадмин — технические события).
export function AuditPage() {
  const { identity } = useCabinetIdentity();
  const language = identity?.me.profile.language ?? "ru";
  const actionLabel = (code: string) => staffActionLabels[code]?.[language] ??
    (language === "kk" ? "Қызметкердің әрекеті" : "Действие сотрудника");
  const [filter, setFilter] = useState<AuditFilter>({ range: null });
  const [entries, setEntries] = useState<AuditEntryJson[]>([]);
  const [grouped, setGrouped] = useState(false);
  const generation = useRef(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actors, setActors] = useState<AuditActor[]>([]);
  const [actorsLoading, setActorsLoading] = useState(true);
  const [actorsError, setActorsError] = useState(false);

  useEffect(() => {
    let active = true;
    void apiFetch<{ items: AuditActor[] }>("/v1/audit/actors")
      .then(response => { if (active) setActors(response.items); })
      .catch(() => { if (active) setActorsError(true); })
      .finally(() => { if (active) setActorsLoading(false); });
    return () => { active = false; };
  }, []);

  const query = useMemo(() => ({
    view: "staff_activity",
    entity_type: filter.entityType,
    actor_person_id: filter.actorPersonId,
    from: filter.range ? filter.range[0] + "T00:00:00+05:00" : undefined,
    to: filter.range ? filter.range[1] + "T23:59:59.999999+05:00" : undefined,
    limit: String(PAGE_SIZE),
  }), [filter]);

  const load = useCallback(async (cursor = "", count = 1) => {
    const g = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const result = await readRowWindow(cursor, count,
        start => apiFetch<AuditListResponse>("/v1/audit", { query: { ...query, cursor: start || undefined } }),
        page => page.entries, page => page.next_cursor, () => g === generation.current);
      if (g !== generation.current) return;
      setEntries(previous => mergeRowBatch(cursor ? previous : [], result.rows));
      setNextCursor(result.next);
    } catch (requestError) {
      if (g !== generation.current) return;
      setError(requestError instanceof ApiClientError ? requestError.message : "Ошибка загрузки журнала");
    } finally {
      if (g === generation.current) setLoading(false);
    }
  }, [query]);

  usePageRefresh(() => load("", entries.length), !loading);
  useEffect(() => {
    void load();
    return () => { generation.current++; };
  }, [load]);

  const changeFilter = (patch: Partial<AuditFilter>) => {
    setFilter((previous) => ({ ...previous, ...patch }));
    setNextCursor(null);
    setEntries([]);
  };

  const columns: ColumnsType<AuditEntryJson> = [
    {
      title: "Время",
      dataIndex: "at",
      width: 170,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: language === "kk" ? "Әрекет" : "Действие",
      dataIndex: "action",
      width: 220,
      render: actionLabel,
      sorter: (a, b) => actionLabel(a.action).localeCompare(actionLabel(b.action), language),
    },
    {
      title: "Сущность",
      key: "entity",
      width: 200,
      sorter: (a, b) => entityLabel(a.entity_type).localeCompare(entityLabel(b.entity_type), "ru"),
      render: (_, record) => {
        const href = relatedObjectLink(record);
        const label = entityLabel(record.entity_type);
        return href ? <Typography.Link href={href}>{label}</Typography.Link> : <Tag>{label}</Tag>;
      },
    },
    {
      title: language === "kk" ? "Пайдаланушы" : "Пользователь",
      dataIndex: "actor_person_id",
      width: 220,
      sorter: (a, b) => actorLabel(a).localeCompare(actorLabel(b), "ru"),
      render: (_, record) => <Space size={4} wrap>
        <Typography.Text>{actorLabel(record)}</Typography.Text>
        {record.emulated_person_id !== null && <Tag color="orange">Эмуляция</Tag>}
      </Space>,
    },
    {
      title: "Причина",
      dataIndex: "reason",
      render: (value: string | null) =>
        value ?? <Typography.Text type="secondary">—</Typography.Text>,
    },
  ];

  const groups = new Map<string, AuditEntryJson[]>();
  if (grouped) {
    for (const entry of entries) {
      const label = actionLabel(entry.action);
      const rows = groups.get(label);
      if (rows) rows.push(entry);
      else groups.set(label, [entry]);
    }
  }
  const renderTable = (rows: AuditEntryJson[]) => (<ConfigurableTable storageKey={grouped ? undefined : "columns.audit"} settingsPlacement="page"
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={rows}
        loading={loading}
        onLoadMore={!grouped && nextCursor ? () => void load(nextCursor) : undefined}
        loadMoreFailed={!!error}
      />);
  return (
    <PageLayout title="Журнал действий" filters={<Space wrap>
        <Select prefix={<ListFilter aria-hidden />}
          aria-label="Сотрудник"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder={actorsError ? "Список сотрудников недоступен" : "Все сотрудники"}
          loading={actorsLoading}
          style={{ width: 280 }}
          options={actors.map(person => ({ value: person.id, label: person.full_name }))}
          value={filter.actorPersonId}
          onChange={value => changeFilter({ actorPersonId: value })}
        />
        <Select prefix={<ListFilter aria-hidden />}
          allowClear
          aria-label="Тип сущности"
          placeholder="Тип сущности"
          style={{ width: 200 }}
          options={ENTITY_TYPES}
          value={filter.entityType}
          onChange={(value) => changeFilter({ entityType: value })}
        />
        <DatePicker.RangePicker
          onChange={(value) =>
            changeFilter({
              range: value === null ? null : [value[0].format("YYYY-MM-DD"), value[1].format("YYYY-MM-DD")],
            })
          }
        />
        <label className="flex min-h-[var(--filter-control-height)] items-center gap-2">
          <Switch checked={grouped} onChange={setGrouped} />
          {language === "kk" ? "Әрекеттер бойынша" : "По действиям"}
        </label>
      </Space>}>
      {error !== null && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

      {grouped && entries.length > 0 ? <>
        {[...groups].sort(([a], [b]) => a.localeCompare(b, language)).map(([label, rows]) =>
          <section key={label}><h3>{label}</h3>{renderTable(rows)}</section>)}
        {nextCursor && <Button disabled={loading} onClick={() => void load(nextCursor)}>Загрузить ещё</Button>}
      </> : renderTable(entries)}
    </PageLayout>
  );
}
