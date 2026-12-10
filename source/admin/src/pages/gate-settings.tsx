import { ListFilter, Plus } from "lucide-react";
import { BARRIER_KINDS, type BarrierKind } from "../../../core/src/domains/access-applications/settings-catalog";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageSearch } from "../components/page-controls";
import { PageLayout } from "../components/page-layout";
import { Alert, Space, Tag, Typography } from "../display-ui";
import { Form, Input, Select } from "../forms-ui";
import { apiFetch, type ApiRequest } from "../lib/api";
import { CardDrawer } from "./card-drawer";

interface Barrier { id: string; name: string; location: string; kind?: BarrierKind; active: boolean }
interface GateSettings { barriers: Barrier[] }

const url = "/v1/access-applications/barriers";
const required = [{ required: true, message: "Заполните это поле" }];
const kinds = Object.entries(BARRIER_KINDS).map(([value, label]) => ({ value, label }));
const barrierKind = (barrier: Barrier) => barrier.kind ?? "barrier";

export function GateSettingsPage() {
  const [data, setData] = useState<GateSettings>();
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<BarrierKind>();
  const [form] = Form.useForm();
  const requestKey = useRef("");
  const inFlight = useRef(false);
  const reload = async () => setData(await apiFetch<GateSettings>(url));
  useEffect(() => { void reload().catch(e => setError(e instanceof Error ? e.message : "Ошибка загрузки")); }, []);

  function open() {
    setDialogError("");
    requestKey.current = crypto.randomUUID();
    form.resetFields();
    setDialog(true);
  }

  async function change(path: string, request: ApiRequest, inDialog = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const showError = inDialog ? setDialogError : setError;
    showError("");
    try {
      await apiFetch(path, request);
      if (inDialog) setDialog(false);
      await reload();
    } catch (e) {
      showError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save() {
    const fields = await form.validateFields().catch(() => null);
    if (!fields || !dialog) return;
    await change(url, { method: "POST", idempotencyKey: requestKey.current,
      body: { name: fields.name, kind: fields.kind } }, true);
  }

  const query = search.trim().toLocaleLowerCase("ru");
  const visible = (data?.barriers ?? []).filter(barrier =>
    (!kind || barrierKind(barrier) === kind) &&
    `${barrier.name} ${barrier.location ?? ""}`.toLocaleLowerCase("ru").includes(query));
  return (
    <PageLayout title="Ограждения"
      actions={<Button type="primary" icon={<Plus aria-hidden />} disabled={busy} onClick={open}>Добавить ограждение</Button>}
      filters={<Space wrap>
        <PageSearch aria-label="Поиск ограждений" placeholder="Название или местоположение" value={search}
          onChange={event => setSearch(event.target.value)} />
        <Select prefix={<ListFilter aria-hidden />} aria-label="Тип ограждения" placeholder="Все типы" allowClear
          value={kind} onChange={setKind} options={kinds} />
      </Space>}>
      {error && <Alert type="error" message={error} />}
      <ConfigurableTable<Barrier> rowKey="id" storageKey="columns.registry.barriers" settingsPlacement="page"
        loading={!data && !error} dataSource={visible} scroll={{ x: 870 }}
        locale={{ emptyText: data?.barriers.length ? "По выбранным условиям ничего не найдено" : "Ограждений пока нет" }}
        columns={[
          { title: "Название", dataIndex: "name", render: (_, barrier) => <>
            <Typography.Text strong>{barrier.name}</Typography.Text>
            {barrier.location && <div><Typography.Text type="secondary">{barrier.location}</Typography.Text></div>}
          </> },
          { title: "Тип", dataIndex: "kind", render: (_, barrier) => BARRIER_KINDS[barrierKind(barrier)] },
          { title: "Состояние", dataIndex: "active", render: (_, barrier) =>
            <Tag>{barrier.active ? "Включён" : "Выключен"}</Tag> },
          { title: "Действия", key: "actions", rowActions: true, render: (_, barrier) =>
            <Button disabled={busy} size="small" aria-label={`${barrier.active ? "Выключить" : "Включить"} ${barrier.name}`}
              onClick={() => void change(`${url}/${barrier.id}`, { method: "PATCH", body: { active: !barrier.active } })}>
              {barrier.active ? "Выключить" : "Включить"}
            </Button>
          },
        ]} />
      <CardDrawer open={!!dialog} title="Новое ограждение"
        onClose={() => setDialog(false)} closeDisabled={busy}
        footer={close => <Space wrap>
          <Button disabled={busy} onClick={close}>Отмена</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>Сохранить</Button>
        </Space>}>
        {dialogError && <Alert type="error" message={dialogError} />}
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Название" rules={required}><Input maxLength={300} /></Form.Item>
          <Form.Item name="kind" label="Тип ограждения" rules={required}><Select options={kinds} /></Form.Item>
        </Form>
      </CardDrawer>
    </PageLayout>
  );
}
