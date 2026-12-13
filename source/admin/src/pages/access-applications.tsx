import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { Alert, Space, Tag } from "../display-ui";
import { Segmented, type TableColumnsType } from "../interactive-ui";
import { apiFetch } from "../lib/api";
import { formatDateTime } from "../lib/format-date";
import { AccessApplicationDrawer } from "./access-application-drawer";

import {
  accessApplicationsApi, accessApplicationsPath, applicationAssignee, applicationKind, applicationState, type Application,
} from "./access-application-model";

interface Queue { items: Application[]; has_more: boolean }

export function AccessApplicationsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<"active" | "archive">("active");
  const [page, setPage] = useState(0);
  const [queue, setQueue] = useState<Queue>({ items: [], has_more: false });
  const [busy, setBusy] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const reload = () => setRefresh(value => value + 1);
  const openApplication = (row: Application) => navigate(`${accessApplicationsPath}/${encodeURIComponent(row.id)}`);

  useEffect(() => {
    let live = true;
    setBusy(true);
    setError("");
    setQueue({ items: [], has_more: false });
    void apiFetch<Queue>(accessApplicationsApi, { query: { archive: String(view === "archive"), page: String(page) } })
      .then(data => { if (live) setQueue(data); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : "Ошибка загрузки"); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [view, page, refresh]);

  const columns: TableColumnsType<Application> = [
    { title: "Номер", dataIndex: "number", render: (number, row) =>
      <Button type="link" onClick={() => openApplication(row)}>{number}</Button> },
    { title: "Вид", dataIndex: "kind", render: (_, row) => applicationKind(row) },
    { title: "Исполнитель", dataIndex: "assignee_name", render: (_, row) => applicationAssignee(row) ?? "—" },
    { title: "Состояние", dataIndex: "state", render: state => <Tag>{applicationState(state)}</Tag> },
    { title: "Дата и время регистрации", dataIndex: "submitted_at", render: formatDateTime },
    { title: "Срок реакции (Алматы)", dataIndex: "reaction_due_at", render: formatDateTime },
    { title: "Срок обработки (Алматы)", dataIndex: "processing_due_at", render: formatDateTime },
  ];

  return <PageLayout title="Заявки" extra={
    <Segmented aria-label="Список заявок" value={view}
      onChange={value => { setView(value); setPage(0); }}
      options={[{ value: "active", label: "Активные" }, { value: "archive", label: "Архив" }]} />
  }>
    {error && <Alert role="alert" type="error" showIcon message={error} />}
    <ConfigurableTable<Application> storageKey="columns.access-applications" settingsPlacement="page"
      rowKey="id" loading={busy} dataSource={queue.items} columns={columns} scroll={{ x: 850 }}
      locale={{ emptyText: view === "archive" ? "Архивных заявок нет" : "Активных заявок нет" }}
      onMobileRowClick={openApplication} mobileRender={row => <div className="mobile-summary">
        <div className="mobile-summary__top">
          <Button type="link" onClick={() => openApplication(row)}>{row.number}</Button>
          <Tag>{applicationState(row.state)}</Tag>
        </div>
        <p className="mobile-summary__title">{applicationKind(row)}</p>
        {row.assignee_name !== undefined && <span className="mobile-summary__meta">{row.assignee_name ?? "Исполнитель не назначен"}</span>}
        {row.submitted_at && <span className="mobile-summary__meta">Регистрация · {formatDateTime(row.submitted_at)}</span>}
        {row.processing_due_at && <span className="mobile-summary__meta">Срок обработки · {formatDateTime(row.processing_due_at)}</span>}
        {row.reaction_due_at && row.reaction_due_at !== row.processing_due_at && <span className="mobile-summary__meta">Срок реакции · {formatDateTime(row.reaction_due_at)}</span>}
      </div>}
    />
    {(page > 0 || queue.has_more) && <Space wrap role="group" aria-label="Страницы заявок">
      <Button disabled={busy || page === 0} onClick={() => setPage(value => value - 1)}>Назад</Button>
      <Button disabled={busy || !queue.has_more} onClick={() => setPage(value => value + 1)}>Далее</Button>
    </Space>}
    {id && <AccessApplicationDrawer key={id} id={id} onChange={reload} onClose={() => navigate(accessApplicationsPath)} />}
  </PageLayout>;
}
