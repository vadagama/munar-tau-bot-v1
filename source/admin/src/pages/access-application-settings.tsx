import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { APPLICATION_KINDS, type ApplicationKind, type ApplicationVariant, type BarrierKind } from "../../../core/src/domains/access-applications/settings-catalog";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { RowActionButton } from "../components/row-action-button";
import { PageLayout } from "../components/page-layout";
import { Alert, Space } from "../display-ui";
import { Form, Select } from "../forms-ui";
import { Modal } from "../interactive-ui";
import { ApiClientError, apiFetch } from "../lib/api";
import { CardDrawer } from "./card-drawer";

interface Assignment {
  kind: ApplicationKind;
  is_test: boolean;
  person_id: string;
  reserve_person_id: string | null;
}

interface Settings {
  assignments: Assignment[];
  kinds?: { kind: ApplicationKind; reaction_seconds: number | null }[];
  variants?: ApplicationVariant[];
  barriers?: { id: string; name: string; kind: BarrierKind }[];
  buildings?: { id: string; name: string }[];
  premises?: { id: string; name: string; is_test: boolean }[];
  staff: { id: string; full_name: string; is_test: boolean }[];
}

interface LegacySettings {
  applications?: Omit<Assignment, "reserve_person_id">[];
  staff: Settings["staff"];
}

type ReactionRuleParams = { hours: number; clock: "calendar" | "working" };
interface ReactionRule {
  key: string;
  version: number | null;
  params: ReactionRuleParams | string | null;
}

const reactionRuleKeys: Partial<Record<ApplicationKind, string>> = {
  gate_opening: "gate_response",
  entrance_pass: "entrance_pass_issue",
};

function reactionDuration(seconds: number) {
  if (seconds % 3600 === 0) return `${seconds / 3600} ч`;
  if (seconds % 60 === 0) return `${seconds / 60} мин`;
  return `${seconds.toLocaleString("ru-RU", { maximumFractionDigits: 3 })} сек`;
}

function reactionText(
  kind: ApplicationKind,
  seconds: number | null | undefined,
  rules: ReactionRule[] | null | undefined,
) {
  if (seconds != null) return reactionDuration(seconds);
  const key = reactionRuleKeys[kind];
  if (!key) return "Срок не задан";
  if (rules === undefined) return "Загрузка срока…";
  if (rules === null) return "Срок недоступен";

  // API возвращает версии от новой к старой внутри каждого регламента.
  const version = rules.find(rule => rule.key === key);
  if (!version?.version || !version.params) return "Регламент не настроен";
  try {
    const params: ReactionRuleParams = typeof version.params === "string" ? JSON.parse(version.params) : version.params;
    if (!Number.isFinite(params?.hours) || params.hours <= 0) return "Срок недоступен";
    const duration = reactionDuration(Math.round(params.hours * 3_600_000) / 1_000);
    return params.clock === "working" ? `${duration} (рабочее время)` : duration;
  } catch {
    return "Срок недоступен";
  }
}

const url = "/v1/access-applications/assignment";
const required = [{ required: true }];
const kinds = Object.keys(APPLICATION_KINDS) as ApplicationKind[];
export function AccessApplicationSettingsPage() {
  const [data, setData] = useState<Settings>();
  const [reactionRules, setReactionRules] = useState<ReactionRule[] | null>();
  const [readOnly, setReadOnly] = useState(false);
  const [editing, setEditing] = useState<ApplicationKind>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [variantToRemove, setVariantToRemove] = useState<ApplicationVariant>();
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [form] = Form.useForm();
  const primary = Form.useWatch("person_id", form);
  const staff = data?.staff ?? [];
  const selectedStaff = staff.find(person => person.id === primary);
  const staffOption = (person: Settings["staff"][number]) => ({
    value: person.id,
    label: person.full_name + (person.is_test ? " (тестовая учётная запись)" : ""),
  });

  useEffect(() => {
    void apiFetch<{ items: ReactionRule[] }>("/v1/registry/time-rules")
      .then(result => setReactionRules(result.items ?? []))
      .catch(() => setReactionRules(null));
    void apiFetch<Settings>(url).then(setData)
      .catch(async error => {
        if (!(error instanceof ApiClientError) ||
          !((error.status === 400 && error.code === "VALIDATION_FAILED") ||
            (error.status === 404 && error.code === "NOT_FOUND"))) throw error;
        // Старый API воспринимает assignment как идентификатор карточки.
        const legacy = await apiFetch<LegacySettings>("/v1/access-applications/barriers");
        setReadOnly(true);
        setData({
          staff: legacy.staff,
          assignments: (legacy.applications ?? []).map(item => ({ ...item, reserve_person_id: null })),
        });
      })
      .catch(e => setError(e instanceof Error ? e.message : "Не удалось загрузить настройки"))
      .finally(() => setLoading(false));
  }, []);

  function open(kind: ApplicationKind) {
    form.resetFields();
    const assignments = data?.assignments.filter(item => item.kind === kind) ?? [];
    const existing = assignments.find(item => !item.is_test) ?? assignments[0];
    if (existing) form.setFieldsValue(existing);
    setFormError("");
    setEditing(kind);
  }

  async function save() {
    if (saving || !editing) return;
    const fields = await form.validateFields().catch(() => null);
    if (!fields) return;
    setFormError("");
    setSaving(true);
    try {
      const assignment = await apiFetch<Assignment>(url, { method: "PUT", body: { kind: editing,
        person_id: fields.person_id, reserve_person_id: fields.reserve_person_id } });
      setData(current => current && { ...current, assignments: [
        ...current.assignments.filter(item => item.kind !== assignment.kind || item.is_test !== assignment.is_test),
        assignment,
      ] });
      setEditing(undefined);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Не удалось сохранить назначение");
    } finally {
      setSaving(false);
    }
  }

  async function removeVariant(variant: ApplicationVariant) {
    setRemoving(true);
    setRemovalError("");
    try {
      await apiFetch(`/v1/access-applications/variants/${variant.id}`, { method: "DELETE" });
      setData(current => current && { ...current, variants: current.variants?.filter(item => item.id !== variant.id) });
      setVariantToRemove(undefined);
    } catch (e) {
      setRemovalError(e instanceof Error ? e.message : "Не удалось удалить вид заявки");
    } finally {
      setRemoving(false);
    }
  }

  function renderStaff(assignments: Assignment[], field: "person_id" | "reserve_person_id") {
    return assignments.length ? assignments.map(item => {
      const id = item[field];
      const person = staff.find(entry => entry.id === id);
      return <div key={String(item.is_test)}>
        {person ? staffOption(person).label : id ? "Сотрудник недоступен" : "Не назначен"}
      </div>;
    }) : "Не назначен";
  }

  const rows = data ? [
    ...kinds.map(kind => ({
      key: kind, kind, label: APPLICATION_KINDS[kind], variant: undefined,
      assignments: data.assignments.filter(item => item.kind === kind).sort((a, b) => Number(a.is_test) - Number(b.is_test)),
    })),
    ...(data.variants ?? []).map(variant => ({
      key: variant.id, kind: variant.kind, label: variant.name, variant, assignments: [variant],
    })),
  ] : [];
  return <PageLayout title="Настройки заявок">
    {error && <Alert type="error" message={error} />}
    {readOnly && <Alert type="info" message="Показаны назначения из прежней версии API. Редактирование будет доступно после обновления сервера." />}
    <ConfigurableTable storageKey="columns.access-application-settings" settingsPlacement="page"
      rowKey="key" loading={loading} scroll={{ x: 900 }} dataSource={rows}
      columns={[
        { title: "Вид заявки", dataIndex: "label" },
        { title: "Дежурный", render: (_, row) => renderStaff(row.assignments, "person_id") },
        { title: "Резервный дежурный", render: (_, row) => renderStaff(row.assignments, "reserve_person_id") },
        { title: "Реакция", render: (_, row) => {
          const minutes = row.variant?.reaction_minutes;
          const seconds = row.variant ? (minutes == null ? null : minutes * 60) : data?.kinds?.find(item => item.kind === row.kind)?.reaction_seconds;
          return reactionText(row.kind, seconds, reactionRules);
        } },
        { title: "Действия", key: "actions", rowActions: true, render: (_, row) =>
          <div className="ui-row-actions">
            {!row.variant && <RowActionButton label={`Редактировать «${row.label}»`} icon={Pencil} disabled={readOnly}
              onClick={() => open(row.kind)} />}
            <RowActionButton label={`Удалить «${row.label}»`} icon={Trash2} danger disabled={readOnly || !row.variant}
              title={!row.variant ? "Базовый вид заявки" : readOnly ? "Доступно после обновления сервера" : undefined}
              onClick={() => { setRemovalError(""); setVariantToRemove(row.variant); }} />
          </div> },
      ]} />
    {variantToRemove && <Modal open title={`Удалить «${variantToRemove.name}»?`}
      okText="Удалить" cancelText="Отмена" okButtonProps={{ danger: true, loading: removing }}
      onOk={() => void removeVariant(variantToRemove)} onCancel={() => { if (!removing) setVariantToRemove(undefined); }}>
      <p>Жители больше не смогут выбрать этот вид. Уже поданные заявки сохранятся.</p>
      {removalError && <Alert type="error" message={removalError} />}
    </Modal>}
    <CardDrawer open={!!editing} title={editing ? APPLICATION_KINDS[editing] : "Настройки заявки"}
      onClose={() => setEditing(undefined)} closeDisabled={saving}
      footer={close => <Space wrap>
        <Button disabled={saving} onClick={close}>Отмена</Button>
        <Button type="primary" loading={saving} onClick={() => void save()}>Сохранить</Button>
      </Space>}>
      {formError && <Alert type="error" message={formError} />}
      <Form form={form} layout="vertical" disabled={saving}>
        <Form.Item name="person_id" label="Дежурный" rules={required}>
          <Select showSearch optionFilterProp="label" options={staff.map(staffOption)} onChange={(value: string) => {
            const person = staff.find(item => item.id === value);
            const assignment = data?.assignments.find(item => item.kind === editing && item.is_test === person?.is_test);
            form.setFieldValue("reserve_person_id", assignment?.reserve_person_id === value
              ? undefined : assignment?.reserve_person_id ?? undefined);
          }} />
        </Form.Item>
        <Form.Item name="reserve_person_id" label="Резервный дежурный" rules={required}>
          <Select disabled={!selectedStaff} showSearch optionFilterProp="label"
            options={staff.filter(item => item.is_test === selectedStaff?.is_test && item.id !== primary).map(staffOption)} />
        </Form.Item>
      </Form>
    </CardDrawer>
  </PageLayout>;
}
