import { BuildingAudiencePresets } from "../components/building-audience-presets";
import { LEGACY_CONSTRUCTION_PHASES, loadConstructionPhaseCatalog } from "../lib/construction-phases";
import { DocumentFileField } from "./document-file-field";
import { loadAudienceBuildings, sortBuildingOptions, type AudienceBuilding } from "../lib/building-options";
import { Popconfirm } from "../interactive-ui";
import { Trash2 } from "lucide-react";
import { mergeRowBatch, readRowWindow } from "../lib/row-window";
import { Alert, List, Space, Tag, Typography } from "../display-ui";
import { useEffect, useRef, useState } from "react";
import { CalendarInput, Form, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { RowActionButton } from "../components/row-action-button";
import { PageLayout } from "../components/page-layout";
import { ConfigurableTable } from "../components/configurable-table";
import { DetailSection } from "../components/detail-section";
import { CardDrawer } from "./card-drawer";
import { ActionPanel } from "./action-panel";
import { apiFetch } from "../lib/api";
import { useCabinetIdentity } from "../lib/identity";
import { usePageRefresh } from "../lib/use-page-refresh";
import { isVersionConflict, VERSION_CONFLICT_MESSAGE } from "./version-conflict";
type Row = Record<string, unknown>;
interface Version extends Row { id: string; version: number; state: string; attachment_id: string; signed_attachment_id?: string }
interface Card extends Row { id: string; title: string; version: number; versions: Version[]; history: Row[]; can_prepare: boolean; can_review: boolean; can_manage: boolean }
const kinds: Record<string, string> = { act: "Акт", work_report: "Отчёт работы", invoice: "Счёт", receipt: "Квитанция", decision_basis: "Основание решения", instruction: "Инструкция", financial_report: "Финансовый отчёт", other: "Другой документ" };
const audiences: Record<string, string> = { resident: "Жители", owner: "Собственники", staff: "Сотрудники", finance: "Финансовая", service: "Поддержка" };
const states: Record<string, string> = { draft: "Черновик", on_review: "На проверке", approved: "Проверен", returned: "Возвращён", needs_fix: "Требует исправления" };
const names: Record<string, string> = { create: "Новый документ", version: "Новая версия", submit: "На проверку", approve: "Проверить", return: "Вернуть", "needs-fix": "Требует исправления", publish: "Опубликовать" };
const required = [{ required: true, message: "Заполните поле" }];
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));

export function DocumentsPage() {
  const { roles, identity } = useCabinetIdentity();
  const manager = roles.some(r => ["chairman", "administrator", "deputy"].includes(r));
  const [rows, setRows] = useState<Row[]>([]), [card, setCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [action, setAction] = useState<string | null>(null);
  const [selected, setSelected] = useState<Version | null>(null), [buildings, setBuildings] = useState<AudienceBuilding[]>([]);
  const [phases, setPhases] = useState<typeof LEGACY_CONSTRUCTION_PHASES>([]);
  const [created, setCreated] = useState<{ id: string; version: number } | null>(null);
  const versionKey = useRef(crypto.randomUUID());
  const buildingOptions = sortBuildingOptions(buildings.map(b => ({ value: b.id, label: b.name || b.code })));
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null), [signed, setSigned] = useState<File | null>(null);
  const [form] = Form.useForm(), key = useRef(crypto.randomUUID()), generation = useRef(0), staged = useRef<{ main?: string; signed?: string }>({});
  const selectedKind = Form.useWatch("kind", form);
  const todayInAlmaty = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Almaty" }).format(new Date());
  const [year, month, day] = todayInAlmaty().split("-");
  const numberPrefix = String(selectedKind ?? "act").replaceAll("_", "-") + "-" + year!.slice(-2) + day + month;
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Не удалось выполнить действие");
  async function load(offset = 0, count = 1) {
    const current = ++generation.current; setBusy(true); setError(null);
    try {
      const result = await readRowWindow(offset, count,
        start => apiFetch<{ items: Row[]; total: number }>(start ? `/v1/documents?offset=${start}` : "/v1/documents"),
        page => page.items, (page, start) => start + page.items.length < page.total ? start + page.items.length : null,
        () => current === generation.current);
      if (current === generation.current) {
        setRows(previous => mergeRowBatch(offset ? previous : [], result.rows));
        setNextOffset(result.next);
      }
    }
    catch (e) { if (current === generation.current) fail(e); }
    finally { if (current === generation.current) setBusy(false); }
  }
  useEffect(() => { setRows([]); setNextOffset(null); setCard(null); setAction(null); void load(); return () => { generation.current++; }; }, [identity?.id]);
  usePageRefresh(() => load(0, rows.length), () => !card && !action && !busy);
  async function open(id: string) {
    const current = ++generation.current; setBusy(true); setError(null);
    try { const next = await apiFetch<Card>(`/v1/documents/${id}`); if (current === generation.current) setCard(next); }
    catch (e) { if (current === generation.current) fail(e); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function begin(next: string, v: Version | null = null) {
    setCreated(null); versionKey.current = crypto.randomUUID();
    setAction(next); setSelected(v); setError(null); form.resetFields(); key.current = crypto.randomUUID(); staged.current = {}; setFile(null); setSigned(null);
    if (next !== "create") return;
    form.setFieldsValue({ kind: "act", audience: "staff", building_ids: [],
      document_date: todayInAlmaty() });
    setBusy(true);
    try {
      setBuildings([]); setPhases([]);
      const [b, catalog] = await Promise.all([loadAudienceBuildings(), loadConstructionPhaseCatalog().catch(() => null)]);
      setPhases(catalog === null ? [] : catalog?.items ?? LEGACY_CONSTRUCTION_PHASES);
      if (catalog === null) setError("Не удалось загрузить очереди строительства. Дома можно выбрать вручную.");
      setBuildings(b.items);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function stage(f: File, field: "main" | "signed", owner: { id: string; version: number }) {
    if (staged.current[field]) return staged.current[field]!;
    const prepared = await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", { method: "POST", body: { owner_type: "document", owner_id: owner.id, expected_version: owner.version, filename: f.name, size: f.size, mime: f.type } });
    await apiFetch(`/v1/files/${prepared.attachment_id}/upload`, { method: "POST", file: f });
    await apiFetch(`/v1/files/${prepared.attachment_id}/complete`, { method: "POST" });
    staged.current[field] = prepared.attachment_id;
    return prepared.attachment_id;
  }
  async function submit() {
    if (busy) return;
    let values: Row;
    try { values = await form.validateFields(); } catch { return; }
    setBusy(true); setError(null);
    try {
      let path = "/v1/documents";
      const body: Row = { ...values };
      if (action !== "create") {
        if (!card) throw new Error("Обновите карточку документа");
        body.expected_version = card.version;
        if (action === "version") {
          if (!file) throw new Error("Выберите файл новой версии");
          path = `/v1/documents/${card.id}/versions`;
          body.attachment_id = await stage(file, "main", card);
          if (signed) body.signed_attachment_id = await stage(signed, "signed", card);
        } else if (action === "publish") { path = `/v1/documents/${card.id}/publish`; body.document_version_id = selected!.id; }
        else path = `/v1/documents/${card.id}/versions/${selected!.version}/${action}`;
      }
      const saved = (action === "create" ? created : null) ?? await apiFetch<{ id: string; version: number }>(path, { method: "POST", body, idempotencyKey: key.current });
      if (action === "create" && file) {
        setCreated(saved);
        try {
          const attachment = await stage(file, "main", saved);
          await apiFetch(`/v1/documents/${saved.id}/versions`, { method: "POST", idempotencyKey: versionKey.current,
            body: { expected_version: saved.version, attachment_id: attachment, reason: "Файл при создании документа" } });
        } catch (e) {
          throw new Error(`Карточка создана. Не удалось сохранить файл. ${e instanceof Error ? e.message : ""}`);
        }
      }
      setCreated(null); setFile(null);
      const id = action === "create" ? String(saved.id) : card!.id;
      setAction(null); form.resetFields(); staged.current = {};
      await open(id);
    } catch (e) {
      if (isVersionConflict(e) && card) {
        setError(VERSION_CONFLICT_MESSAGE);
        try { setCard(await apiFetch<Card>(`/v1/documents/${card.id}`)); } catch { /* Сохранить форму и первоначальную ошибку конфликта. */ }
      } else fail(e);
    } finally { setBusy(false); }
  }
  async function remove(row: Row) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/documents/${row.id}/delete`, { method: "POST", body: { expected_version: row.version }, idempotencyKey: crypto.randomUUID() });
      await load(0, rows.length);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function download(id: string) {
    setBusy(true); setError(null);
    try { const result = await apiFetch<{ url: string }>(`/v1/files/${id}/url`); window.open(result.url, "_blank", "noopener,noreferrer"); }
    catch (e) { fail(e); } finally { setBusy(false); }
  }
  const close = () => { setCard(null); setAction(null); void load(); };
  return <PageLayout title="Документы" actions={<Space wrap>{manager && <Button type="primary" onClick={() => void begin("create")} disabled={busy}>Новый документ</Button>}</Space>}>
    {error && !card && !action && <Alert type="error" showIcon message={error} />}
    <ConfigurableTable rowKey="id" dataSource={rows} onLoadMore={nextOffset !== null && !card && !action ? () => void load(nextOffset) : undefined} loadMoreFailed={!!error} loading={busy && !card && !action} locale={{ emptyText: "Документов нет" }} scroll={{ x: 650 }} columns={[
      { title: "Название", dataIndex: "title", render: (title, r) => <Button type="link" onClick={() => void open(String(r.id))} disabled={busy}>{String(title)}</Button> }, { title: "Тип", dataIndex: "kind", render: (v: string) => kinds[v] ?? v },
      { title: "Дата", dataIndex: "document_date", render: (v: string) => v ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty" }).format(new Date(v)) : "—" },
      { title: "Действия", key: "actions", rowActions: true, render: (_, r) => r.can_delete === true && (
        <Popconfirm title={`Удалить документ «${r.title}»?`} okText="Удалить" cancelText="Отмена" okButtonProps={{ danger: true }} onConfirm={() => void remove(r)}>
          <RowActionButton label={`Удалить документ «${r.title}»`} icon={Trash2} danger disabled={busy} />
        </Popconfirm>) },
    ]} />
    <CardDrawer open={!!card || action === "create"} title={card?.title ?? "Новый документ"} onClose={close} closeDisabled={busy}>
      {error && !action && <Alert type="error" showIcon message={error} />}
      {card && <>
        <DetailSection title="Карточка документа">{!!card.document_number && <Typography.Paragraph>Номер документа: {String(card.document_number)}</Typography.Paragraph>}<Typography.Paragraph>Аудитория: {audiences[String(card.audience)]}. Стороны: {String(card.parties ?? "—")}</Typography.Paragraph><Typography.Paragraph>Telegram-подтверждение не является подписанием юридического акта.</Typography.Paragraph>
          {card.can_prepare && <Button onClick={() => void begin("version")} disabled={busy}>Новая версия</Button>}
        </DetailSection>
        <DetailSection title="Версии"><List dataSource={card.versions} locale={{ emptyText: "Версий пока нет" }} renderItem={v => <List.Item><Space direction="vertical" style={{ width: "100%" }}>
          <Space wrap><Typography.Text>Версия {v.version}</Typography.Text><Tag color={v.state === "needs_fix" ? "error" : undefined}>{states[v.state] ?? v.state}</Tag></Space>
          {!!v.review_comment && <Typography.Paragraph>{String(v.review_comment)}</Typography.Paragraph>}
          {v.signed_attachment_id && (card.can_prepare || card.can_review || card.can_manage) && <Typography.Paragraph>Способ проверки подписи: {String(v.signature_method ?? "—")}<br />Основание: {String(v.signature_basis ?? "—")}</Typography.Paragraph>}
          <Space wrap><Button onClick={() => void download(v.attachment_id)} disabled={busy}>Файл версии {v.version}</Button>{v.signed_attachment_id && <Button onClick={() => void download(v.signed_attachment_id!)} disabled={busy}>Подписанный экземпляр</Button>}
            {card.can_prepare && v.state === "draft" && <Button onClick={() => void begin("submit", v)}>На проверку</Button>}
            {card.can_review && v.state === "on_review" && <><Button onClick={() => void begin("approve", v)}>Проверить</Button><Button onClick={() => void begin("return", v)}>Вернуть</Button></>}
            {card.can_review && v.state === "approved" && <Button danger onClick={() => void begin("needs-fix", v)}>Требует исправления</Button>}
            {card.can_manage && v.state === "approved" && card.published_version_id !== v.id && <Button onClick={() => void begin("publish", v)}>Опубликовать</Button>}
          </Space>
        </Space></List.Item>} /></DetailSection>
        {!!card.history.length && <DetailSection title="История проверки"><List dataSource={card.history} renderItem={h => <List.Item>{String(h.reason)}</List.Item>} /></DetailSection>}
      </>}
      <ActionPanel open={!!action} title={names[action ?? ""] ?? "Документ"} busy={busy} error={error} form={form} hasUnsavedChanges={() => !!file || !!signed} onCancel={() => { setAction(null); setError(null); if (created) void open(created.id); }} onOk={() => void submit()} okText="Сохранить">
        <Form layout="vertical" form={form}>
          {action === "create" && <>
            <Form.Item label="Номер документа"><Input aria-label="Номер документа" readOnly value={numberPrefix + "-…"} title="Порядковый номер присваивается при сохранении" /></Form.Item>
            <Form.Item label="Дата документа" name="document_date" rules={required}><CalendarInput disabled={!!created} /></Form.Item>
            <Form.Item label="Название" name="title" rules={required}><Input disabled={!!created} maxLength={10000} /></Form.Item>
            <Form.Item label="Тип документа" name="kind" rules={required}><Select disabled={!!created} options={options(kinds)} /></Form.Item>
            <Form.Item label="Аудитория" name="audience" rules={required}><Select disabled={!!created} options={options(audiences).filter(o => o.value !== "service")} /></Form.Item>
            <Form.Item label="Дома" name="building_ids"><Select mode="multiple" disabled={!!created} options={buildingOptions} /></Form.Item>
            <BuildingAudiencePresets form={form} buildingIds={buildingOptions.map(b => b.value)} phases={phases}
              phaseByBuilding={new Map(buildings.map(b => [b.id, b.construction_phase]))} disabled={busy || !!created} />
            <DocumentFileField file={file} disabled={busy} onChange={next => {
              setFile(next); delete staged.current.main; versionKey.current = crypto.randomUUID();
            }} />
          </>}
          {action === "version" && <>
            <Form.Item label="Файл новой версии" required><Input type="file" aria-label="Файл новой версии" onChange={e => { setFile(e.target.files?.[0] ?? null); delete staged.current.main; }} /></Form.Item>
            <Form.Item label="Подписанный вне системы экземпляр"><Input type="file" aria-label="Подписанный экземпляр" onChange={e => { setSigned(e.target.files?.[0] ?? null); delete staged.current.signed; }} /></Form.Item>
            {signed && <><Form.Item label="Способ проверки подписи" name="signature_method" rules={required}><Input /></Form.Item><Form.Item label="Основание проверки подписи" name="signature_basis" rules={required}><Input /></Form.Item></>}
          </>}
          {action !== "create" && <Form.Item label="Причина / основание" name="reason" rules={required}><Input.TextArea rows={3} maxLength={10000} /></Form.Item>}
        </Form>
      </ActionPanel>
    </CardDrawer>
  </PageLayout>;
}
