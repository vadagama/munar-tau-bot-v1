import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { ListFilters, type FilterValues } from "../components/list-filters";
import { PageSearch } from "../components/page-controls";
import { PageLayout } from "../components/page-layout";
import { Alert, Space, Tag } from "../display-ui";
import { Segmented, type TableColumnsType } from "../interactive-ui";
import { apiFetch } from "@munar/client/api";
import { sortBuildingOptions } from "../lib/building-options";
import { formatDateTime } from "../lib/format-date";
import { AccessApplicationDrawer } from "./access-application-drawer";

import {
  accessApplicationsApi, accessApplicationsPath, applicationAssignee, applicationKind, applicationProcessingTime, applicationState, applicationStatusOptions, type Application,
} from "./access-application-model";

interface Queue { items: Application[]; has_more: boolean }

export function AccessApplicationsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [view, setView] = useState<"active" | "archive" | "all">(() => params.get("archive") === "all" ? "all" : params.get("archive") === "true" ? "archive" : "active");
  const [hour, setHour] = useState(() => params.get("hour") ?? undefined);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filters, setFilters] = useState<FilterValues>(() => ({ from: params.get("from") ?? "", to: params.get("to") ?? "", state: params.get("state") ?? undefined }));
  const [buildings, setBuildings] = useState<{ value: string; label: string }[]>([]);
  const [buildingsError, setBuildingsError] = useState("");
  const invalidPeriod = !!filters.from && !!filters.to && filters.from > filters.to;
  const filtered = !!(appliedSearch || filters.state || filters.related || filters.from || filters.to);
  const [page, setPage] = useState(0);
  const [queue, setQueue] = useState<Queue>({ items: [], has_more: false });
  const [busy, setBusy] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const reload = () => setRefresh(value => value + 1);
  const querySuffix = params.size ? `?${params.toString()}` : "";
  const openApplication = (row: Application) => navigate(`${accessApplicationsPath}/${encodeURIComponent(row.id)}${querySuffix}`);

  useEffect(() => {
    let live = true;
    void apiFetch<{ items: { id: string; name: string | null; code: string }[] }>(`${accessApplicationsApi}/building-options`)
      .then(({ items }) => {
        if (live) setBuildings(sortBuildingOptions(items.map(b => ({ value: b.id, label: b.name || b.code }))));
      })
      .catch(() => { if (live) setBuildingsError("Не удалось загрузить список зданий для фильтра"); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    setError("");
    setQueue({ items: [], has_more: false });
    if (invalidPeriod) { setBusy(false); return; }
    setBusy(true);
    void apiFetch<Queue>(accessApplicationsApi, { query: {
      archive: view === "all" ? "all" : String(view === "archive"), hour, page: String(page), search: appliedSearch || undefined,
      building_id: filters.related, state: filters.state, from: filters.from || undefined, to: filters.to || undefined,
    } })
      .then(data => { if (live) setQueue(data); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : "Ошибка загрузки"); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [view, page, refresh, appliedSearch, filters, invalidPeriod, hour]);

  const columns: TableColumnsType<Application> = [
    { title: "Номер", dataIndex: "number", render: (number, row) =>
      <Button type="link" onClick={() => openApplication(row)}>{number}</Button> },
    { title: "Вид", dataIndex: "kind", render: (_, row) => applicationKind(row) },
    { title: "Инициатор", dataIndex: "author_name", render: value => value ?? "—" },
    { title: "Исполнитель", dataIndex: "assignee_name", render: (_, row) => applicationAssignee(row) ?? "—" },
    { title: "Состояние", dataIndex: "state", render: state => <Tag>{applicationState(state)}</Tag> },
    { title: "Дата и время регистрации", dataIndex: "submitted_at", render: formatDateTime },
    { title: "Срок реакции (Алматы)", dataIndex: "reaction_due_at", render: formatDateTime },
    { title: "Время обработки заявки", dataIndex: "processing_seconds", render: applicationProcessingTime },
  ];

  return <PageLayout title="Заявки" extra={
    <Segmented aria-label="Список заявок" value={view}
      onChange={value => { setView(value); setPage(0); setFilters(current => ({ ...current, state: undefined })); }}
      options={[...(params.get("archive") === "all" ? [{ value: "all" as const, label: "Все" }] : []), { value: "active", label: "Активные" }, { value: "archive", label: "Архив" }]} />
  } filters={<ListFilters
    dateCaption="Дата регистрации"
    dateLabels={["Дата регистрации с", "Дата регистрации по"]}
    search={<PageSearch aria-label="Поиск заявок" placeholder="Номер, описание или инициатор" value={search}
      onChange={event => setSearch(event.target.value)} onSearch={() => { setPage(0); setAppliedSearch(search.trim()); }} />}
    values={filters} onChange={next => { setPage(0); if (next.from !== filters.from || next.to !== filters.to) setHour(undefined); setFilters(next); }}
    stateLabel="Статус заявки" stateOptions={view === "all" ? [...applicationStatusOptions(false), ...applicationStatusOptions(true)] : applicationStatusOptions(view === "archive")}
    relatedLabel="Фильтр по зданию" relatedOptions={buildings}
  />}>
    {hour !== undefined && <p>Время регистрации по Алматы: {hour}:00–{Number(hour) + 6}:00</p>}
    {invalidPeriod && <Alert role="alert" type="error" showIcon message="Дата начала периода позже даты окончания" />}
    {buildingsError && <Alert type="warning" showIcon message={buildingsError} />}
    {error && <Alert role="alert" type="error" showIcon message={error} />}
    <ConfigurableTable<Application> storageKey="columns.access-applications" settingsPlacement="page"
      rowKey="id" loading={busy} dataSource={queue.items} columns={columns} scroll={{ x: 1080 }}
      locale={{ emptyText: invalidPeriod ? "Укажите корректный период" : filtered ? "По заданным фильтрам заявок нет"
        : view === "archive" ? "Архивных заявок нет" : "Активных заявок нет" }}
      onMobileRowClick={openApplication} mobileRender={row => <div className="mobile-summary">
        <div className="mobile-summary__top">
          <Button type="link" onClick={() => openApplication(row)}>{row.number}</Button>
          <Tag>{applicationState(row.state)}</Tag>
        </div>
        <p className="mobile-summary__title">{applicationKind(row)}</p>
        {row.author_name && <span className="mobile-summary__meta">Инициатор · {row.author_name}</span>}
        {row.assignee_name !== undefined && <span className="mobile-summary__meta">{row.assignee_name ?? "Исполнитель не назначен"}</span>}
        {row.submitted_at && <span className="mobile-summary__meta">Регистрация · {formatDateTime(row.submitted_at)}</span>}
        {row.processing_seconds != null && <span className="mobile-summary__meta">Время обработки заявки · {applicationProcessingTime(row.processing_seconds)}</span>}
        {row.reaction_due_at && row.reaction_due_at !== row.processing_due_at && <span className="mobile-summary__meta">Срок реакции · {formatDateTime(row.reaction_due_at)}</span>}
      </div>}
    />
    {(page > 0 || queue.has_more) && <Space wrap role="group" aria-label="Страницы заявок">
      <Button disabled={busy || page === 0} onClick={() => setPage(value => value - 1)}>Назад</Button>
      <Button disabled={busy || !queue.has_more} onClick={() => setPage(value => value + 1)}>Далее</Button>
    </Space>}
    {id && <AccessApplicationDrawer key={id} id={id} onChange={reload} onClose={() => navigate(accessApplicationsPath + querySuffix)} />}
  </PageLayout>;
}
