import { useEffect, useRef, useState } from "react";
import { FileDown, ListFilter } from "lucide-react";
import { isGateStaffRole } from "../../../core/src/domains/access-applications/gate-access";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { FilterDate } from "../components/filter-date";
import { PageLayout } from "../components/page-layout";
import { Alert, Space } from "../display-ui";
import { Select } from "../forms-ui";
import { Tabs, type TableColumnsType } from "../interactive-ui";
import { apiFetch } from "@munar/client/api";
import { sortBuildingOptions } from "../lib/building-options";
import { formatDateTime } from "../lib/format-date";
import { useCabinetIdentity } from "../lib/identity";
import { mergeRowBatch, readRowWindow } from "@munar/client/row-window";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { accessApplicationsPath, applicationKind } from "./access-application-model";
import { useReportExport } from "./report-exports";
import { ReportSummary } from "./report-summary";
import { reportTitles, reportStates, reportNumber, type ReportKind, type ReportView, type ReportRow } from "./report-types";

function monthPeriod() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Almaty", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const next = new Date(Date.UTC(Number(parts.year), Number(parts.month), 1)).toISOString().slice(0, 10);
  return { from: `${parts.year}-${parts.month}-01`, to: next };
}

function reportHref(kind: ReportKind, id: string) {
  const encoded = encodeURIComponent(id);
  if (kind === "requests") return `/requests?request=${encoded}`;
  if (kind === "tasks") return `/tasks?task=${encoded}`;
  return `${accessApplicationsPath}/${encoded}`;
}

function reportColumns(kind: ReportKind): TableColumnsType<ReportRow> {
  const columns: TableColumnsType<ReportRow> = [
    { key: "number", title: "Номер", dataIndex: "number", render: (number, row) => <a href={reportHref(kind, row.id)}>{number}</a> },
    kind === "applications"
      ? { key: "title", title: "Вид заявки", render: (_, row) => applicationKind({ kind: row.kind ?? "", variant_name: row.variant_name }) }
      : { key: "title", title: kind === "requests" ? "Категория" : "Название", dataIndex: kind === "requests" ? "category" : "title",
          render: value => value ?? "Нет данных" },
    { key: "state", title: "Состояние", dataIndex: "state", render: value => reportStates[kind][value] ?? "Нет данных" },
    { key: "assignee", title: "Исполнитель", dataIndex: "assignee_name", render: value => value ?? "Нет данных" },
  ];
  if (kind === "applications") return [...columns,
    { key: "submitted", title: "Регистрация (Алматы)", dataIndex: "submitted_at", render: formatDateTime },
    { key: "reaction", title: "Срок реакции (Алматы)", dataIndex: "reaction_due_at", render: formatDateTime },
  ];
  return [...columns,
    { key: "time", title: "Календарные минуты", dataIndex: "calendar_minutes", render: reportNumber },
  ];
}

export function ReportsPage() {
  const { identity, roles } = useCabinetIdentity();
  const key = JSON.stringify([
    identity?.me?.profile.id ?? identity?.id, identity?.me?.emulation?.session_id,
    identity?.me?.assignments, [...roles].sort(),
  ]);
  const kinds: ReportKind[] = [];
  if (roles.some(role => ["chairman", "administrator", "deputy"].includes(role))) kinds.push("requests");
  if (roles.length) kinds.push("tasks");
  if (roles.some(isGateStaffRole)) kinds.push("applications");
  if (!kinds.length) return <PageLayout title="Отчётность">
    <Alert type="info" message="Отчёты доступны сотрудникам ОСИ"/>
  </PageLayout>;
  return <ReportPanel key={key} kinds={kinds} exportAllowed={roles.some(role => ["chairman", "administrator"].includes(role))}/>;
}

function ReportPanel({ kinds, exportAllowed }: { kinds: ReportKind[]; exportAllowed: boolean }) {
  const [kind, setKind] = useState<ReportKind>(kinds[0] ?? "tasks");
  const [dates, setDates] = useState(monthPeriod);
  const [buildings, setBuildings] = useState<string[]>([]);
  const [assignee, setAssignee] = useState<string>();
  const [state, setState] = useState<string>();
  const [loaded, setLoaded] = useState<{ fingerprint: string; data: ReportView; nextOffset: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const filters = { ...dates, building_ids: buildings.length ? buildings.join(",") : undefined, assignee_id: assignee, state };
  const fingerprint = JSON.stringify({ kind, ...filters });
  const current = loaded?.fingerprint === fingerprint ? loaded : null;
  const data = current?.data;
  const nextOffset = current?.nextOffset ?? null;
  const reportExport = useReportExport(kind, filters);

  async function load(offset = 0, count = 1) {
    const version = ++generation.current;
    setBusy(true);
    setError(null);
    try {
      const result = await readRowWindow(offset, count,
        start => apiFetch<ReportView>(`/v1/reports/${kind}`, { query: { ...filters, limit: "50", offset: String(start) } }),
        page => page.items ?? [], (page, start) => page.has_more ? start + page.items.length : null,
        () => version === generation.current);
      if (version !== generation.current) return;
      setLoaded(previous => ({
        fingerprint,
        nextOffset: result.next,
        data: { ...result.page, items: mergeRowBatch(offset ? previous?.data.items ?? [] : [], result.rows) },
      }));
    } catch (e) {
      if (version !== generation.current) return;
      if (!offset) setLoaded(null);
      setError(e instanceof Error ? e.message : "Отчёт недоступен");
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    return () => { generation.current++; };
  }, [fingerprint]);
  usePageRefresh(() => load(0, data?.items.length), !busy);

  function switchKind(next: string) {
    if (next === kind) return;
    setLoaded(null);
    setKind(next as ReportKind);
    setState(undefined);
    setAssignee(undefined);
    setBuildings([]);
  }

  const excel = exportAllowed && <Button
    aria-label="Скачать Excel" title="Скачать Excel"
    icon={<FileDown aria-hidden/>} disabled={busy || !data} loading={reportExport.busy}
    onClick={() => void reportExport.download()}
  />;
  return <PageLayout title="Отчётность" tableActions={excel} filters={<Space wrap>
    <FilterDate label="От (включительно)" aria-label="Начало периода" value={dates.from} onChange={from => setDates({ ...dates, from })}/>
    <FilterDate label="До (исключительно)" aria-label="Конец периода" value={dates.to} onChange={to => setDates({ ...dates, to })}/>
    <Select prefix={<ListFilter aria-hidden/>} aria-label="Дома отчёта" mode="multiple" allowClear placeholder="Все доступные дома"
      style={{ minWidth: 200 }} value={buildings} options={sortBuildingOptions((loaded?.data.filter_options.buildings ?? []).map(b => ({ value: b.id, label: b.label })))} onChange={setBuildings}/>
    <Select prefix={<ListFilter aria-hidden/>} aria-label="Исполнитель отчёта" allowClear placeholder="Все доступные исполнители"
      style={{ minWidth: 210 }} value={assignee} options={loaded?.data.filter_options.assignees.map(a => ({ value: a.id, label: a.name })) ?? []} onChange={setAssignee}/>
    <Select prefix={<ListFilter aria-hidden/>} aria-label="Состояние отчёта" allowClear placeholder="Все состояния"
      style={{ minWidth: 190 }} value={state} options={Object.entries(reportStates[kind]).map(([value, label]) => ({ value, label }))} onChange={setState}/>
  </Space>}>
    <Tabs activeKey={kind} onChange={switchKind} items={kinds.map(key => ({ key, label: reportTitles[key] }))}/>
    {reportExport.busy && <span className="sr-only" role="status">Формируется файл Excel</span>}
    {reportExport.error && <Alert role="alert" type="error" message={reportExport.error}/>}
    {error && <Alert role="alert" type="error" message={error}/>}
    {current && <>
      <ReportSummary report={current.data}/>
      <ConfigurableTable storageKey={`reports-${kind}`} settingsPlacement="page"
        onMobileRowClick={row => { window.location.href = reportHref(kind, row.id); }}
        rowKey="id" loading={busy} dataSource={current.data.items} loadMoreFailed={!!error}
        onLoadMore={nextOffset === null ? undefined : () => void load(nextOffset)}
        locale={{ emptyText: "Объектов за выбранный период нет" }}
        scroll={{ x: kind === "applications" ? 850 : 680 }} columns={reportColumns(kind)}/>
    </>}
  </PageLayout>;
}
