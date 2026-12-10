import { useEffect, useState } from "react";
import { APPLICATION_KINDS, type ApplicationKind, type ApplicationKindSettings, type ApplicationVariant, type BarrierKind } from "../../../core/src/domains/access-applications/settings-catalog";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { Alert, Space } from "../display-ui";
import { Form, Input, InputNumber, Select } from "../forms-ui";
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
  kinds?: ApplicationKindSettings[];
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

const url = "/v1/access-applications/assignment";
const required = [{ required: true }];
const kinds = Object.keys(APPLICATION_KINDS) as ApplicationKind[];
export function AccessApplicationSettingsPage() {
  const [data, setData] = useState<Settings>();
  const [readOnly, setReadOnly] = useState(false);
  const [editing, setEditing] = useState<ApplicationKind>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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

  const kindSettings = (kind: ApplicationKind) => data?.kinds?.find(item => item.kind === kind);
  const kindName = (kind: ApplicationKind) => kindSettings(kind)?.name ?? APPLICATION_KINDS[kind];
  const units = [
    { value: 1, label: "Секунды" }, { value: 60, label: "Минуты" }, { value: 3600, label: "Часы" },
  ];
  function open(kind: ApplicationKind) {
    form.resetFields();
    const assignments = data?.assignments.filter(item => item.kind === kind) ?? [];
    const existing = assignments.find(item => !item.is_test) ?? assignments[0];
    const seconds = kindSettings(kind)?.reaction_seconds;
    const unit = seconds && seconds % 3600 === 0 ? 3600 : seconds && seconds % 60 !== 0 ? 1 : 60;
    form.setFieldsValue({ ...existing, name: kindName(kind), reaction_unit: unit,
      reaction_value: seconds == null ? undefined : seconds / unit });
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
      const assignment = await apiFetch<Assignment & ApplicationKindSettings>(url, { method: "PUT", body: { kind: editing,
        person_id: fields.person_id, reserve_person_id: fields.reserve_person_id, name: fields.name,
        reaction_seconds: fields.reaction_value == null ? null : Math.round(Number(fields.reaction_value) * Number(fields.reaction_unit)) } });
      setData(current => current && { ...current, assignments: [
        ...current.assignments.filter(item => item.kind !== assignment.kind || item.is_test !== assignment.is_test),
        assignment,
      ], kinds: [...(current.kinds ?? []).filter(item => item.kind !== assignment.kind), assignment] });
      setEditing(undefined);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Не удалось сохранить назначение");
    } finally {
      setSaving(false);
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
      key: kind, kind, label: kindName(kind), variant: undefined,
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
        { title: "Вид заявки", dataIndex: "label", render: (_, row) => row.variant || readOnly ? row.label :
          <Button type="link" onClick={() => open(row.kind)}>{row.label}</Button> },
        { title: "Объекты", render: (_, row) => {
          if (!row.variant) return row.kind === "gate_opening" || row.kind === "permanent_vehicle" ? "Шлагбаумы"
            : row.kind === "parking_access" ? "Парковочные места" : "Здания";
          const { barrier_ids, building_ids, premises_ids } = row.variant;
          const names = [
            ...(data?.barriers ?? []).filter(item => barrier_ids.includes(item.id)),
            ...(data?.buildings ?? []).filter(item => building_ids.includes(item.id)),
            ...(data?.premises ?? []).filter(item => premises_ids.includes(item.id)),
          ];
          return names.length ? names.map(item => <div key={item.id}>{item.name}</div>) : "Все доступные";
        } },
        { title: "Дежурный", render: (_, row) => renderStaff(row.assignments, "person_id") },
        { title: "Резервный дежурный", render: (_, row) => renderStaff(row.assignments, "reserve_person_id") },
        { title: "Реакция", render: (_, row) => {
          const seconds = row.variant ? (row.variant.reaction_minutes ?? 0) * 60 : kindSettings(row.kind)?.reaction_seconds;
          if (!seconds) return row.kind === "gate_opening" || row.kind === "entrance_pass" ? "По регламенту" : "Не задана";
          return seconds % 3600 === 0 ? `${seconds / 3600} ч` : seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} сек`;
        } },
      ]} />
    <CardDrawer open={!!editing} title={editing ? kindName(editing) : "Настройки заявки"}
      onClose={() => setEditing(undefined)} closeDisabled={saving}
      footer={close => <Space wrap>
        <Button disabled={saving} onClick={close}>Отмена</Button>
        <Button type="primary" loading={saving} onClick={() => void save()}>Сохранить</Button>
      </Space>}>
      {formError && <Alert type="error" message={formError} />}
      <Form form={form} layout="vertical" disabled={saving}>
        <Form.Item name="name" label="Название заявки" rules={required}><Input maxLength={120} /></Form.Item>
        {editing && <Form.Item label="Объекты">
          <ul aria-label="Доступные объекты" className="m-0 max-h-40 list-none overflow-y-auto rounded-md border p-2">
            {(editing === "gate_opening" || editing === "permanent_vehicle"
              ? data?.barriers?.filter(item => item.kind === "barrier")
              : editing === "parking_access" ? data?.premises?.filter(item => item.is_test === (selectedStaff?.is_test ?? false)) : data?.buildings
            )?.map(item => <li key={item.id}>{item.name}</li>)}
          </ul>
        </Form.Item>}
        {(editing === "permanent_vehicle" || editing === "parking_access" || editing === "entrance_pass") &&
          <Form.Item label="Житель"><Input readOnly value="Собственник или житель, связанный с его помещением" /></Form.Item>}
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
        <Form.Item name="reaction_value" label="Реакция" rules={[{ required: editing === "cleaning", type: "number", min: 1 / 3600 }]}>
          <InputNumber min={1 / 3600} />
        </Form.Item>
        <Form.Item name="reaction_unit" label="Единица времени"><Select options={units} /></Form.Item>
      </Form>
    </CardDrawer>
  </PageLayout>;
}
