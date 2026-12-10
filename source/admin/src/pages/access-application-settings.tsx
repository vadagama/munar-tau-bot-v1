import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { APPLICATION_KINDS, BARRIER_KINDS, type ApplicationKind, type ApplicationVariant, type BarrierKind } from "../../../core/src/domains/access-applications/settings-catalog";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { RowActionButton } from "../components/row-action-button";
import { PageLayout } from "../components/page-layout";
import { Alert, Space } from "../display-ui";
import { Form, Input, InputNumber, Select } from "../forms-ui";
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
const fieldModes = [
  { value: "hidden", label: "Скрыто" },
  { value: "optional", label: "Необязательно" },
  { value: "required", label: "Обязательно" },
];

export function AccessApplicationSettingsPage() {
  const [data, setData] = useState<Settings>();
  const [readOnly, setReadOnly] = useState(false);
  const [editing, setEditing] = useState<ApplicationKind | ApplicationVariant | "new">();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [variantToRemove, setVariantToRemove] = useState<ApplicationVariant>();
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [form] = Form.useForm();
  const key = useRef("");
  const baseKind = Form.useWatch("kind", form);
  const reaction = Form.useWatch("reaction_minutes", form);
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

  function open(target: ApplicationKind | ApplicationVariant | "new") {
    key.current = crypto.randomUUID();
    form.resetFields();
    if (typeof target === "object") form.setFieldsValue(target);
    else if (target === "new") form.setFieldsValue({ comment_mode: "hidden", track_mode: "optional" });
    else {
      const assignments = data?.assignments.filter(item => item.kind === target) ?? [];
      const existing = assignments.find(item => !item.is_test) ?? assignments[0];
      if (existing) form.setFieldsValue(existing);
    }
    setFormError("");
    setEditing(target);
  }

  async function save() {
    if (saving || !editing) return;
    const fields = await form.validateFields().catch(() => null);
    if (!fields) return;
    setFormError("");
    setSaving(true);
    try {
      if (editing === "new" || typeof editing === "object") {
        const id = typeof editing === "object" ? editing.id : undefined;
        const saved = await apiFetch<ApplicationVariant>(`/v1/access-applications/variants${id ? `/${id}` : ""}`, {
          method: id ? "PATCH" : "POST", idempotencyKey: key.current,
          body: { ...fields, barrier_ids: fields.barrier_ids ?? [], building_ids: fields.building_ids ?? [],
            premises_ids: fields.premises_ids ?? [] },
        });
        setData(current => current && { ...current, variants: [
          ...(current.variants ?? []).filter(item => item.id !== saved.id), saved,
        ] });
        setEditing(undefined);
        return;
      }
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

  const editingVariant = editing === "new" || typeof editing === "object";
  const objects = (items: { id: string; name: string }[] = []) => items.map(item => ({ value: item.id, label: item.name }));
  const rows = data ? [
    ...kinds.map(kind => ({
      key: kind, kind, label: APPLICATION_KINDS[kind], variant: undefined,
      assignments: data.assignments.filter(item => item.kind === kind).sort((a, b) => Number(a.is_test) - Number(b.is_test)),
    })),
    ...(data.variants ?? []).map(variant => ({
      key: variant.id, kind: variant.kind, label: variant.name, variant, assignments: [variant],
    })),
  ] : [];
  return <PageLayout title="Настройки заявок"
    actions={<Button type="primary" disabled={!data || readOnly} onClick={() => open("new")}>Добавить вид заявки</Button>}>
    {error && <Alert type="error" message={error} />}
    {readOnly && <Alert type="info" message="Показаны назначения из прежней версии API. Редактирование будет доступно после обновления сервера." />}
    <ConfigurableTable storageKey="columns.access-application-settings" settingsPlacement="page"
      rowKey="key" loading={loading} scroll={{ x: 900 }} dataSource={rows}
      columns={[
        { title: "Вид заявки", dataIndex: "label" },
        { title: "Базовый сценарий", dataIndex: "kind", render: (_, row) => row.variant ? APPLICATION_KINDS[row.kind] : "—" },
        { title: "Объекты", render: (_, row) => {
          if (!row.variant) return "По сценарию";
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
        { title: "Реакция", render: (_, row) => row.variant?.reaction_minutes ? `${row.variant.reaction_minutes} мин` : "По сценарию" },
        { title: "Действия", key: "actions", rowActions: true, render: (_, row) =>
          <div className="ui-row-actions">
            <RowActionButton label={`Редактировать «${row.label}»`} icon={Pencil} disabled={readOnly}
              onClick={() => open(row.variant ?? row.kind)} />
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
    <CardDrawer open={!!editing} title={editing === "new" ? "Новый вид заявки" : typeof editing === "object" ? editing.name
      : editing ? APPLICATION_KINDS[editing] : "Настройки заявки"}
      onClose={() => setEditing(undefined)} closeDisabled={saving}
      footer={close => <Space wrap>
        <Button disabled={saving} onClick={close}>Отмена</Button>
        <Button type="primary" loading={saving} onClick={() => void save()}>Сохранить</Button>
      </Space>}>
      {formError && <Alert type="error" message={formError} />}
      <Form form={form} layout="vertical" disabled={saving}>
        {editingVariant && <>
          <Form.Item name="name" label="Название" rules={required}><Input maxLength={120} /></Form.Item>
          <Form.Item name="kind" label="Базовый сценарий" rules={required}>
            <Select disabled={editing !== "new"} options={kinds.map(value => ({ value, label: APPLICATION_KINDS[value] }))} />
          </Form.Item>
          {baseKind === "gate_opening" && <Form.Item name="barrier_ids" label="Ограждения" extra="Без выбора доступны включённые шлагбаумы.">
            <Select mode="multiple" showSearch optionFilterProp="label" options={(data?.barriers ?? []).map(item => ({
              value: item.id, label: `${item.name} · ${BARRIER_KINDS[item.kind]}`,
            }))} />
          </Form.Item>}
          <Form.Item name="building_ids" label="Здания">
            <Select mode="multiple" showSearch optionFilterProp="label" options={objects(data?.buildings)} />
          </Form.Item>
        </>}
        <Form.Item name="person_id" label="Дежурный" rules={required}>
          <Select showSearch optionFilterProp="label" options={staff.filter(person =>
            typeof editing !== "object" || editing.is_test === person.is_test).map(staffOption)} onChange={(value: string) => {
            const person = staff.find(item => item.id === value);
            if (editingVariant) {
              const current = staff.find(item => item.id === form.getFieldValue("reserve_person_id"));
              if (selectedStaff && selectedStaff.is_test !== person?.is_test) form.setFieldValue("premises_ids", []);
              if (current?.id === value || current?.is_test !== person?.is_test) form.setFieldValue("reserve_person_id", undefined);
              return;
            }
            const assignment = data?.assignments.find(item => item.kind === editing && item.is_test === person?.is_test);
            form.setFieldValue("reserve_person_id", assignment?.reserve_person_id === value
              ? undefined : assignment?.reserve_person_id ?? undefined);
          }} />
        </Form.Item>
        <Form.Item name="reserve_person_id" label="Резервный дежурный" rules={required}>
          <Select disabled={!selectedStaff} showSearch optionFilterProp="label"
            options={staff.filter(item => item.is_test === selectedStaff?.is_test && item.id !== primary).map(staffOption)} />
        </Form.Item>
        {editingVariant && <>
          <Form.Item name="premises_ids" label="Помещения" extra="Доступны помещения в выбранных зданиях и отдельно указанные помещения.">
            <Select mode="multiple" showSearch optionFilterProp="label" disabled={!selectedStaff}
              options={objects(data?.premises?.filter(item => item.is_test === selectedStaff?.is_test))} />
          </Form.Item>
          <Form.Item name="comment_mode" label="Поле «Комментарий»" rules={required}><Select options={fieldModes} /></Form.Item>
          {baseKind === "gate_opening" && <Form.Item name="track_mode" label="Поле «Ссылка на трек»" rules={required}>
            <Select options={fieldModes} />
          </Form.Item>}
          <Form.Item name="reaction_minutes" label="Срок реакции, минут" extra="Пустое поле сохраняет регламент базового сценария."
            rules={[{ type: "integer", min: 1, max: 1440 }]}><InputNumber min={1} max={1440} precision={0} /></Form.Item>
          {baseKind === "gate_opening" && reaction != null && <Form.Item name="advance_minutes" label="Начать отсчёт за, минут до приезда"
            rules={[{ type: "integer", min: 0, max: 1440 }]}><InputNumber min={0} max={1440} precision={0} /></Form.Item>}
        </>}
      </Form>
    </CardDrawer>
  </PageLayout>;
}
