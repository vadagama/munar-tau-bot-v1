import { formatDateTime } from "../lib/format-date";
import { loadAudienceBuildings, sortBuildingOptions, type AudienceBuilding } from "../lib/building-options";
import { LEGACY_CONSTRUCTION_PHASES, loadConstructionPhaseCatalog } from "../lib/construction-phases";
import { Alert, List, Space, Typography } from "../display-ui";
import { BuildingAudiencePresets } from "../components/building-audience-presets";
import { DeadlineDatePicker } from "../components/deadline-input";
import { ProcessOverview, ProcessActions, ProcessHistory } from "../components/process-card";
import { publicationGuidance, processActionHint } from "../components/process-guidance";
import { DetailSection } from "../components/detail-section";
import { ConfigurableTable } from "../components/configurable-table";
import { ListFilters, type FilterValues } from "../components/list-filters";
import { PageSearch } from "../components/page-controls";
import { Segmented } from "../interactive-ui";
import { PageLayout } from "../components/page-layout";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { isVersionConflict, VERSION_CONFLICT_MESSAGE } from "./version-conflict";
import { ActionPanel } from "./action-panel";
import dayjs from "dayjs";
import { useEffect, useRef, useState } from "react";
import { Checkbox, DatePicker, Form, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { ApiClientError, apiFetch, type ApiRequest } from "@munar/client/api";
import { useCabinetIdentity } from "../lib/identity";
import { CardDrawer } from "./card-drawer";
import { FinancialArchive, type FinancialArchiveVersion } from "./financial-archive";
import { FinancialPackageFields, type DocumentVersionOption } from "./financial-package-fields";
import { financialEditValues, financialPublicationValues } from "./financial-package-values";
import { PublicationReportFiles, SavedPublicationFiles, type ReportFile, type SavedPublicationFile } from "./publication-report-files";
type Row = Record<string, unknown>;
const required = [{ required: true, message: "Заполните поле" }];
const kinds: Record<string, string> = {
  announcement: "Объявление",
  outage: "Плановое отключение",
  work_report: "Отчёт о работе",
  financial_report: "Финансовый отчёт",
};
const actionNames: Record<string, string> = {
  create: "Новая публикация", edit: "Редактирование публикации",
  media: "Выбрать фото и видео", problem: "Сообщить о проблеме",
  submit_approval: "На согласование председателю", publish: "Опубликовать",
  schedule: "Запланировать публикацию", approve: "Разрешить публикацию",
  update_outage: "Обновить план отключения", restore: "Подтвердить восстановление",
  archive: "В архив",
  delete: "Удалить черновик",
};
const states: Record<string, string> = {
  draft: "Черновик",
  pending_approval: "На согласовании",
  scheduled: "Запланирована",
  published: "Опубликована",
  archived: "В архиве",
};
const almatyDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Almaty" });

export function PublicationsPage() {
  const { roles, identity } = useCabinetIdentity(),
    manager = roles.some((r) =>
      ["chairman", "administrator", "deputy"].includes(r)
    );
  const [rows, setRows] = useState<Row[]>([]),
    [card, setCard] = useState<Row | null>(null),
    [buildings, setBuildings] = useState<AudienceBuilding[]>([]),
    [phases, setPhases] = useState<typeof LEGACY_CONSTRUCTION_PHASES>([]),
    [phaseLoadFailed, setPhaseLoadFailed] = useState(false),
    [people, setPeople] = useState<Row[]>([]),
    [reportFiles, setReportFiles] = useState<ReportFile[]>([]),
    [uploadPaused, setUploadPaused] = useState(false),
    [versions, setVersions] = useState<DocumentVersionOption[]>([]), [obligations, setObligations] = useState<Row[]>([]),
    [moreVersions, setMoreVersions] = useState(false), [moreObligations, setMoreObligations] = useState(false),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [action, setAction] = useState<string | null>(null),
    [form] = Form.useForm();
  const [view, setView] = useState<"active" | "archive">("active");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>({ from: "", to: "" });
  const invalidPeriod = !!filters.from && !!filters.to && filters.from > filters.to;
  const visibleRows = rows.filter(row => {
    if (invalidPeriod || (row.state === "archived") !== (view === "archive")) return false;
    if (filters.state && row.state !== filters.state) return false;
    if (filters.related && !(Array.isArray(row.building_ids) && row.building_ids.includes(filters.related))) return false;
    if (filters.from || filters.to) {
      const date = new Date(String(row.published_at));
      if (!Number.isFinite(date.getTime())) return false;
      const day = almatyDay.format(date);
      if ((filters.from && day < filters.from) || (filters.to && day > filters.to)) return false;
    }
    return !query || [row.title, row.body, row.author_name, kinds[String(row.kind)]]
      .some(value => typeof value === "string" && value.toLocaleLowerCase("ru").includes(query));
  });
  const kind = Form.useWatch("kind", form), documentIds = Form.useWatch("document_version_ids", form) as string[] | undefined,
    key = useRef(crypto.randomUUID()),
    generation = useRef(0), cardGeneration = useRef(0), versionOffset = useRef(0), obligationOffset = useRef(0),
    savedReport = useRef<Row | null>(null), submitting = useRef(false);
  const financial = card?.kind === "financial_report";
  const requiresDocument = card?.requires_document === true;
  const buildingOptions = sortBuildingOptions(buildings.map(b => ({ value: String(b.id), label: b.name ?? b.code })));
  const phaseByBuilding = new Map(buildings.map(b => [String(b.id), b.construction_phase]));
  const canManage = financial ? card.can_manage === true : manager;
  const canApprove = financial ? card.can_approve === true : roles.includes("chairman");
  const actionTitle = action === "approve" && financial ? "Разрешить финансовый выпуск" : actionNames[action ?? ""] ?? "Действие с публикацией";
  const currentPackage = ((card?.financial_versions as Row[]) ?? []).find(v => v.id === card?.financial_version_id);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Ошибка запроса");
  async function refresh() {
    const g = ++generation.current;
    setBusy(true);
    try {
      type Page = { items: Row[]; next_offset?: number | null };
      let page = await apiFetch<Page>("/v1/publications");
      const collected = new Map<string, Row>();
      while (g === generation.current) {
        for (const row of page.items) collected.set(String(row.id), row);
        if (page.next_offset == null) break;
        page = await apiFetch<Page>("/v1/publications", { query: { offset: String(page.next_offset) } });
      }
      if (g === generation.current) setRows([...collected.values()]);
    } catch (e) {
      if (g === generation.current) fail(e);
    } finally {
      if (g === generation.current) setBusy(false);
    }
  }
  usePageRefresh(refresh, () => !busy && !action && !card);
  useEffect(() => {
    let current = true;
    setCard(null); setAction(null); setBuildings([]);
    void loadAudienceBuildings().then(data => {
      if (current) setBuildings(data.items ?? []);
    }).catch(e => { if (current) fail(e); });
    void refresh();
    return () => {
      current = false;
      generation.current++;
      cardGeneration.current++;
    };
  }, [identity?.id]);
  async function open(id: string) {
    const g = ++cardGeneration.current;
    try {
      const next = await apiFetch<Row>(`/v1/publications/${id}`);
      if (g === cardGeneration.current) { setCard(next); setError(null); }
    } catch (e) {
      if (g === cardGeneration.current) fail(e);
    }
  }
  async function begin(a: string) {
    if (a === "create") { cardGeneration.current++; setCard(null); }
    const g = cardGeneration.current;
    setError(null);
    setBusy(true);
    setAction(a);
    setReportFiles([]);
    savedReport.current = null;
    key.current = crypto.randomUUID();
    form.resetFields();
    form.setFieldsValue({ kind: "announcement" });
    try {
      if (a === "edit" && card) {
        form.setFieldsValue({
          ...card,
          ...(card.kind === "financial_report" ? financialEditValues(card) : {}),
          planned_start: card.planned_start
            ? dayjs(String(card.planned_start))
            : undefined,
          planned_end: card.planned_end
            ? dayjs(String(card.planned_end))
            : undefined,
        });
      }
      if (a === "media") {
        form.setFieldsValue({
          attachment_ids: ((card?.files as Row[]) ?? []).map((f) => f.id),
        });
      }
      if (a === "create" || a === "edit") {
        try {
          const [b, p, v, o, catalog] = await Promise.all([
            loadAudienceBuildings(),
            apiFetch<{ persons: Row[] }>("/v1/incidents/context"),
            apiFetch<{ items: DocumentVersionOption[]; has_more: boolean }>("/v1/documents/version-options"),
            apiFetch<{ items: Row[]; has_more: boolean }>("/v1/financial-obligations"),
            loadConstructionPhaseCatalog().catch(() => null),
          ]);
          if (g !== cardGeneration.current) return;
          setBuildings(b.items);
          setPhases(catalog === null ? [] : catalog?.items ?? LEGACY_CONSTRUCTION_PHASES);
          setPhaseLoadFailed(catalog === null);
          setPeople(p.persons);
          const selected = a === "edit" && card?.kind !== "financial_report" ? (card?.document_versions as DocumentVersionOption[]) ?? [] : [];
          setVersions([...new Map([...v.items, ...selected].map(item => [item.id, item])).values()]); setMoreVersions(v.has_more); versionOffset.current = 0;
          setObligations(o.items); setMoreObligations(o.has_more); obligationOffset.current = 0;
        } catch (e) {
          fail(e);
        }
      }
    } finally { if (g === cardGeneration.current) setBusy(false); }
  }
  async function loadMoreVersions() {
    setBusy(true); const g = cardGeneration.current;
    try { const next = await apiFetch<{ items: DocumentVersionOption[]; has_more: boolean }>(`/v1/documents/version-options?offset=${versionOffset.current + 200}`);
      if (g === cardGeneration.current) { versionOffset.current += 200; setVersions(old => [...old, ...next.items.filter(item => !old.some(previous => previous.id === item.id))]); setMoreVersions(next.has_more); } }
    catch (e) { if (g === cardGeneration.current) fail(e); } finally { if (g === cardGeneration.current) setBusy(false); }
  }
  async function loadMoreObligations() {
    setBusy(true); const g = cardGeneration.current;
    try { const next = await apiFetch<{ items: Row[]; has_more: boolean }>(`/v1/financial-obligations?offset=${obligationOffset.current + 200}`);
      if (g === cardGeneration.current) { obligationOffset.current += 200; setObligations(old => [...old, ...next.items]); setMoreObligations(next.has_more); } }
    catch (e) { if (g === cardGeneration.current) fail(e); } finally { if (g === cardGeneration.current) setBusy(false); }
  }
  async function uploadReportFiles(id: string) {
    async function uploadRequest<T>(path: string, request: ApiRequest): Promise<T> {
      try {
        return await apiFetch<T>(path, request);
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 429) throw error;
        setUploadPaused(true);
        await new Promise(resolve => setTimeout(resolve, 60_000));
        setUploadPaused(false);
        return apiFetch<T>(path, request);
      }
    }
    for (const item of reportFiles) {
      if (item.complete) continue;
      let attachmentId = item.attachmentId;
      if (attachmentId) {
        await uploadRequest(`/v1/files/${attachmentId}/retry`, { method: "POST" });
      } else {
        const { attachment_id } = await uploadRequest<{ attachment_id: string }>("/v1/files/upload-url", {
          method: "POST",
          body: { owner_type: "publication", owner_id: id, filename: item.file.name, size: item.file.size, mime: item.file.type },
        });
        attachmentId = attachment_id;
        setReportFiles(files => files.map(file => file.key === item.key ? { ...file, attachmentId } : file));
      }
      await uploadRequest(`/v1/files/${attachmentId}/upload`, { method: "POST", file: item.file });
      await uploadRequest(`/v1/files/${attachmentId}/complete`, { method: "POST" });
      setReportFiles(files => files.map(file => file.key === item.key ? { ...file, complete: true } : file));
    }
  }
  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    try {
      const values = financialPublicationValues(await form.validateFields());
      delete values.replace_unavailable_documents;
      if ((action === "create" || action === "edit") && values.kind !== "financial_report") {
        if (values.kind === "outage") {
          values.service = (action === "edit" ? card?.service : null) ?? values.title;
        }
        const selectedDocuments = values.document_version_ids as string[] | undefined;
        values.requires_document = requiresDocument || !!selectedDocuments?.length;
      }
      for (
        const name of [
          "planned_start",
          "planned_end",
          "publish_at",
          "restored_at",
        ]
      ) if (values[name]) values[name] = (values[name] as dayjs.Dayjs).toISOString();
      setBusy(true);
      setError(null);
      const result = savedReport.current ?? await apiFetch<Row>(
        action === "create"
          ? "/v1/publications"
          : action === "edit"
          ? `/v1/publications/${card!.id}`
          : `/v1/publications/${card!.id}/${
            action === "media"
              ? "media"
              : action === "problem"
              ? "problems"
              : "transitions"
          }`,
        {
          method: action === "edit" ? "PATCH" : "POST",
          body: action === "create"
            ? values
            : { ...values, action, expected_version: card!.version },
          idempotencyKey: key.current,
        },
      );
      if ((action === "create" || action === "edit") && kind === "work_report" && reportFiles.length) {
        savedReport.current = result;
        try {
          await uploadReportFiles(String(result.id));
        } catch (e) {
          throw new Error(`Черновик сохранён. Не удалось загрузить все файлы. ${e instanceof Error ? e.message : "Повторите сохранение."}`);
        }
      }
      if (action === "delete") {
        cardGeneration.current++;
        setCard(null);
        setRows(rows => rows.filter(row => row.id !== result.id));
      }
      await refresh();
      if (action !== "problem" && action !== "delete") await open(String(result.id));
      setAction(null);
      savedReport.current = null;
      setReportFiles([]);
    } catch (e) {
      if (e instanceof Error) fail(e);
      if (isVersionConflict(e) && card) {
        try {
          setCard(await apiFetch<Row>(`/v1/publications/${card.id}`));
          setError(VERSION_CONFLICT_MESSAGE);
        } catch (refreshError) { fail(refreshError); }
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <PageLayout title="Публикации"
      extra={<Segmented aria-label="Список публикаций" value={view}
        options={[{ value: "active", label: "Активные" }, { value: "archive", label: "Архив" }]}
        onChange={next => { setView(next); setFilters(previous => ({ ...previous, state: undefined })); }} />}
      filters={<ListFilters values={filters} onChange={setFilters}
        search={<PageSearch aria-label="Поиск публикаций" placeholder="Название, текст, вид или автор" value={search}
          onChange={event => setSearch(event.target.value)} allowClear onSearch={value => setQuery(value.trim().toLocaleLowerCase("ru"))} />}
        relatedLabel="Фильтр по зданию" relatedOptions={buildingOptions}
        stateLabel="Состояние публикации" stateOptions={Object.entries(states)
          .filter(([state]) => (state === "archived") === (view === "archive"))
          .map(([value, label]) => ({ value, label }))}
        dateCaption="Дата публикации" dateLabels={["Дата публикации с", "Дата публикации по"]} />}
      actions={manager ? (<Space wrap>
        {manager && (
          <Button type="primary" onClick={() => void begin("create")}>
            Создать публикацию
          </Button>
        )}
      </Space>) : null}>

      {error && !card && !action && <Alert type="error" message={error} showIcon />}

      <ConfigurableTable storageKey="columns.publications" settingsPlacement="page" onMobileRowClick={r => void open(String(r.id))}
        rowKey="id"
        dataSource={visibleRows}
        mobileRender={r => <div className="mobile-summary"><Button type="link" onClick={() => void open(String(r.id))}>{String(r.title)}</Button><div>{kinds[String(r.kind)]} · {states[String(r.state)]}</div>
          <div>Дата публикации: {formatDateTime(r.published_at)}</div>
          <div>Автор публикации: {String(r.author_name || "—")}</div>
        </div>}
        loading={busy}
        scroll={{ x: 650 }}
        locale={{ emptyText: invalidPeriod ? "Дата начала периода позже даты окончания"
          : query || filters.state || filters.related || filters.from || filters.to ? "По заданным фильтрам публикаций нет"
          : view === "archive" ? "Архивных публикаций нет" : "Публикаций нет" }}
        columns={[{ title: "Название", dataIndex: "title", render: (title, r) => <Button type="link" onClick={() => void open(String(r.id))}>{String(title)}</Button> }, {
          title: "Вид",
          dataIndex: "kind",
          render: (k) => kinds[String(k)],
        }, {
          title: "Состояние",
          dataIndex: "state",
          render: (s) => states[String(s)],
        }, {
          title: "Дата публикации", dataIndex: "published_at", render: formatDateTime,
        }, {
          title: "Автор публикации", dataIndex: "author_name", render: name => String(name || "—"),
        }]}
      />
      <CardDrawer
        open={!!card || !!action}
        title={card ? String(card.title) : "Новая публикация"}
        closeDisabled={busy}
        onClose={() => { cardGeneration.current++; setCard(null); }}
      >
        {error && card && !action && <Alert role="alert" type="error" showIcon message={error} />}
        {card && (
          <div key={String(card.id)} className="process-card-content">
          <ProcessOverview guidance={publicationGuidance(card, canManage, canApprove)} state={states[String(card.state)]} due={card.publish_at} dueLabel="Публикация">
            <ProcessActions primary={publicationGuidance(card, canManage, canApprove).primary}>
          {card.kind === "work_report" && card.state === "published" && (
            <Button key="problem" onClick={() => void begin("problem")}>
              Сообщить о проблеме с этой работой
            </Button>
          )}
          {canManage && (
            <>
              {(card.state === "draft" || (financial && card.state === "published")) && (
                <>
                  <Button key="edit" onClick={() => void begin("edit")}>
                    {financial && card.state === "published" ? "Подготовить исправление" : "Редактировать"}
                  </Button>
                  {card.kind === "work_report" && !!card.common_work_id && (
                    <Button key="media" onClick={() => void begin("media")}>
                      Выбрать фото и видео
                    </Button>
                  )}
                </>
              )}
              {card.state === "draft" && (
                <>
                  {card.kind === "financial_report" && !card.approved_by
                    ? (
                      <Button key="submit_approval" onClick={() => void begin("submit_approval")}>
                        На согласование председателю
                      </Button>
                    )
                    : (
                      <>
                        <Button key="publish"
                          type="primary"
                          onClick={() => void begin("publish")}
                        >
                          Опубликовать
                        </Button>
                        <Button key="schedule" onClick={() => void begin("schedule")}>
                          Запланировать
                        </Button>
                      </>
                    )}
                </>
              )}
              {card.state === "pending_approval" &&
                canApprove && (
                <Button key="approve" onClick={() => void begin("approve")}>
                  {financial ? "Разрешить финансовый выпуск" : "Разрешить публикацию"}
                </Button>
              )}
              {card.state === "published" && card.kind === "outage" &&
                !card.restored_at && (
                <>
                  <Button key="update_outage" onClick={() => void begin("update_outage")}>
                    Обновить план
                  </Button>
                  <Button key="restore"
                    onClick={() => void begin("restore")}
                  >
                    Подтвердить восстановление
                  </Button>
                </>
              )}
              {["published", "scheduled"].includes(String(card.state)) && (
                <Button key="archive" onClick={() => void begin("archive")}>В архив</Button>
              )}
              {card.can_delete === true && <Button key="delete" onClick={() => void begin("delete")}>Удалить</Button>}
            </>
          )}
            </ProcessActions>
          </ProcessOverview>
          <DetailSection title="Содержание публикации">
          <Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>
            {String(card.body)}
          </Typography.Paragraph>
          {card.kind === "outage" && (
            <Alert
              type="info"
              message={`План: ${card.planned_start} — ${card.planned_end}. Фактическое восстановление: ${
                card.restored_at ?? "не подтверждено"
              }`}
            />
          )}
          <SavedPublicationFiles key={String(card.id)} publicationId={String(card.id)}
            files={(card.files as SavedPublicationFile[]) ?? []} onError={fail} />
          </DetailSection>
          {card.kind === "financial_report" && <FinancialArchive publicationId={String(card.id)} versions={(card.financial_versions as FinancialArchiveVersion[]) ?? []} onError={fail} />}
          <ProcessHistory>
          <List
            dataSource={(card.history as Row[]) ?? []}
            renderItem={(h) => (
              <List.Item>{String(h.at)} — версия {String(h.version)}</List.Item>
            )}
          />
          </ProcessHistory>
          </div>
        )}
      <ActionPanel
        description={processActionHint("publication", action)}
        form={form}
        error={error}
        full={action === "create" || action === "edit"}
        open={!!action}
        title={actionTitle}
        okText={savedReport.current ? "Повторить сохранение" : action === "edit" ? "Сохранить изменения" : action === "create" ? "Создать публикацию" : action === "media" ? "Сохранить материалы" : action === "problem" ? "Отправить сообщение" : actionTitle}
        onCancel={() => {
          const draft = savedReport.current;
          savedReport.current = null;
          setReportFiles([]);
          setAction(null);
          if (draft) { void refresh(); void open(String(draft.id)); }
        }}
        hasUnsavedChanges={() => reportFiles.some(file => !file.complete)}
        onOk={() => void submit()}
        busy={busy}
        okDanger={action === "delete"}
      >
        <Form form={form} layout="vertical" disabled={busy || !!savedReport.current}>
          {action !== "create" && action !== "archive" && (financial || kind === "financial_report" || requiresDocument || (action === "edit" && !!documentIds?.length)) && <Form.Item name="reason" label="Служебная причина" rules={required}><Input.TextArea /></Form.Item>}
          {["create", "edit"].includes(action ?? "") && (
            <>
              <Form.Item name="kind" label="Вид" rules={required}>
                <Select
                  disabled={action === "edit" && financial}
                  options={Object.entries(kinds).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
              </Form.Item>
              {kind !== "work_report" && <Form.Item name="title" label="Название" rules={required}>
                <Input />
              </Form.Item>}
              <Form.Item name="body" label="Текст для жителей" rules={kind === "work_report" ? [] : required}>
                <Input.TextArea rows={5} />
              </Form.Item>
              <div className="my-4 [&>.cabinet-field]:mb-2">
                <Form.Item name="building_ids" label="Аудитория" rules={required}>
                  <Select mode="multiple" disabled={kind === "financial_report"} options={buildingOptions} />
                </Form.Item>
                {kind !== "financial_report" && <>
                  <BuildingAudiencePresets form={form} buildingIds={buildingOptions.map(option => option.value)}
                    phaseByBuilding={phaseByBuilding} phases={phases} disabled={busy} />
                  {phaseLoadFailed && <Typography.Text type="secondary" className="block mt-2">Не удалось загрузить очереди строительства.</Typography.Text>}
                </>}
              </div>
              {kind === "financial_report" ? <>
                <FinancialPackageFields form={form} obligations={obligations.filter(o => o.publication_id == null || o.publication_id === card?.id)} versions={versions} existing={(currentPackage?.documents as Row[]) ?? []} />
                {moreObligations && <Button onClick={() => void loadMoreObligations()}>Ещё обязанности</Button>}
                <Form.Item name="correction_note" label="Публичное пояснение исправления" rules={action === "edit" && ((card?.financial_versions as Row[]) ?? []).some(v => !!v.published_at) ? required : []}><Input.TextArea /></Form.Item>
              </> : (kind !== "work_report" || requiresDocument) && (action !== "create" || kind !== "outage") && <details className="mb-4" open={requiresDocument || undefined}>
                <summary className="cursor-pointer">{requiresDocument ? "Документы-основания" : "Добавить документ-основание"}</summary>
                <div className="mt-3">
                {card?.document_selection_incomplete === true && <>
                  <Alert type="warning" showIcon message="Часть прежних оснований недоступна. Выберите полный комплект заново и явно подтвердите замену." />
                  <Form.Item name="replace_unavailable_documents" valuePropName="checked" rules={[{ validator: async (_, value) => { if (value !== true) throw new Error("Подтвердите замену недоступных оснований"); } }]}><Checkbox>Заменить недоступные основания выбранным комплектом</Checkbox></Form.Item>
                </>}
                <Form.Item name="document_version_ids" label="Проверенные документальные основания" rules={requiresDocument ? required : []}><Select mode="multiple" showSearch optionFilterProp="label" options={versions.map(v => ({ value: v.id, label: `${v.title} · версия ${v.version}${v.available === false ? " · недоступно для выпуска" : ""}`, disabled: v.available === false }))} /></Form.Item>
                {versions.filter(v => v.available === false && documentIds?.includes(v.id)).map(v => <Button key={v.id} onClick={() => form.setFieldValue("document_version_ids", (documentIds ?? []).filter(id => id !== v.id))}>Убрать недействительное основание: {v.title} · версия {v.version}</Button>)}
                {moreVersions && <Button onClick={() => void loadMoreVersions()}>Ещё версии документов</Button>}
                </div>
              </details>}
              {kind === "financial_report" && moreVersions && <Button onClick={() => void loadMoreVersions()}>Ещё версии документов</Button>}
              {kind === "outage" && (
                <>
                  <Form.Item
                    name="responsible_person_id"
                    label="Ответственный"
                    rules={required}
                  >
                    <Select
                      options={people.map((p) => ({
                        value: String(p.id),
                        label: String(p.full_name),
                      }))}
                    />
                  </Form.Item>
                  {[["planned_start", "Начало"], ["planned_end", "Окончание"]]
                    .map(([name, label]) => (
                      <Form.Item
                        key={name}
                        name={name}
                        label={label}
                        rules={required}
                      >
                        {name === "planned_end"
                          ? <DeadlineDatePicker showTime format="DD.MM.YYYY HH:mm" />
                          : <DatePicker showTime format="DD.MM.YYYY HH:mm" />}
                      </Form.Item>
                    ))}
                </>
              )}
            </>
          )}
          {action === "media" && (
            <>
              <Form.Item
                name="attachment_ids"
                label="Выбранные материалы"
                rules={required}
              >
                <Select
                  mode="multiple"
                  options={((card?.available_files as Row[]) ?? []).map(
                    (f) => ({ value: String(f.id), label: String(f.filename) }),
                  )}
                />
              </Form.Item>
              <Form.Item name="privacy_checked" valuePropName="checked">
                <Checkbox>
                  Проверено: выбранные материалы можно раскрыть аудитории
                  публикации; чужих личных данных нет
                </Checkbox>
              </Form.Item>
            </>
          )}
          {action === "problem" && (
            <>
              <Form.Item name="building_id" label="Объект" rules={required}>
                <Select
                  options={sortBuildingOptions(((card?.building_ids as string[]) ?? []).map(value => {
                    const building = buildings.find(b => b.id === value);
                    return { value, label: building?.name ?? building?.code ?? "Объект публикации" };
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="location_text"
                label="Где сохранилась проблема"
                rules={required}
              >
                <Input />
              </Form.Item>
              <Form.Item name="text" label="Описание" rules={required}>
                <Input.TextArea />
              </Form.Item>
            </>
          )}
          {action === "schedule" && (
            <Form.Item
              name="publish_at"
              label="Время публикации"
              rules={required}
            >
              <DatePicker showTime format="DD.MM.YYYY HH:mm" />
            </Form.Item>
          )}
          {action === "approve" && (
            <Form.Item
              name="approval_note"
              label="Основание внешних согласований"
              rules={required}
            >
              <Input.TextArea />
            </Form.Item>
          )}
          {["restore", "update_outage"].includes(action ?? "") && (
            <>
              <Form.Item
                name="body"
                label="Обновление для жителей"
                rules={required}
              >
                <Input.TextArea />
              </Form.Item>
              <Form.Item
                name={action === "restore" ? "restored_at" : "planned_end"}
                label={action === "restore"
                  ? "Фактическое восстановление"
                  : "Новый срок окончания"}
                rules={required}
              >
                {action === "restore"
                  ? <DatePicker showTime format="DD.MM.YYYY HH:mm" />
                  : <DeadlineDatePicker showTime format="DD.MM.YYYY HH:mm" />}
              </Form.Item>
              {action === "restore" && (
                <Form.Item
                  name="restoration_method"
                  label="Как проверено восстановление"
                  rules={required}
                >
                  <Input.TextArea />
                </Form.Item>
              )}
            </>
          )}
          {action === "publish" && (
            <Alert
              type="warning"
              showIcon
              message="Проверьте текст и аудиторию. Публикация будет доступна жителям и попадёт в их уведомления по настройкам."
            />
          )}
        </Form>
        {uploadPaused && <p role="status" className="text-sm text-muted-foreground">Загрузка продолжится автоматически в течение минуты.</p>}
        {(action === "create" || action === "edit") && kind === "work_report" && !card?.common_work_id &&
          <PublicationReportFiles files={reportFiles} disabled={busy}
            onAdd={files => {
              if (files.some(file => !file.size || file.size > 20 * 1024 * 1024)) {
                setError("Размер каждого файла должен быть от 1 байта до 20 МиБ.");
                return;
              }
              setError(null);
              setReportFiles(previous => [...previous, ...files.map(file => ({ file, key: crypto.randomUUID() }))]);
            }}
            onRemove={id => setReportFiles(files => files.filter(file => file.key !== id))}
          />}
      </ActionPanel>
      </CardDrawer>
    </PageLayout>
  );
}
