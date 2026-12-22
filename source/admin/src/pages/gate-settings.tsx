import { ListFilter, Plus } from "lucide-react";
import { parseBarrierCoordinates } from "../../../core/src/domains/access-applications/barrier-coordinates";
import { BARRIER_KINDS, barrierNeedsBuilding, type BarrierKind } from "../../../core/src/domains/access-applications/settings-catalog";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/cabinet-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageSearch } from "../components/page-controls";
import { PageLayout } from "../components/page-layout";
import { Alert, Space, Tag, Typography } from "../display-ui";
import { Form, Input, Select } from "../forms-ui";
import { apiFetch, type ApiRequest } from "@munar/client/api";
import { loadAudienceBuildings, sortBuildingOptions } from "../lib/building-options";
import { CardDrawer } from "./card-drawer";

interface Barrier { id: string; name: string; location: string; kind?: BarrierKind; building_id?: string | null; latitude?: number | null; longitude?: number | null; description?: string | null; active: boolean }
interface GateSettings {
  barriers: Barrier[];
  buildings?: { id: string; name: string }[];
  supports_coordinates?: boolean;
  supports_description?: boolean;
  supports_editing?: boolean;
}

const url = "/v1/access-applications/barriers";
const required = [{ required: true, message: "Заполните это поле" }];
const kinds = Object.entries(BARRIER_KINDS).map(([value, label]) => ({ value, label }));
const barrierKind = (barrier: Barrier) => barrier.kind ?? "barrier";
function coordinatesLabel(barrier: Barrier) {
  if (barrier.latitude != null && barrier.longitude != null) return `${barrier.latitude}, ${barrier.longitude}`;
  return parseBarrierCoordinates(barrier.location ?? "") ? barrier.location : "";
}

const normalizeLabel = (value: string) => value.trim().replace(/\s+/gu, " ").toLocaleLowerCase("ru");

export function GateSettingsPage() {
  const [data, setData] = useState<GateSettings>();
  const [dialog, setDialog] = useState<"create" | Barrier>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<BarrierKind>();
  const [form] = Form.useForm();
  const formKind = Form.useWatch("kind", form);
  const needsBuilding = barrierNeedsBuilding(formKind);
  const coordinateText = (Form.useWatch("coordinates", form) as string | undefined)?.trim();
  const descriptionText = (Form.useWatch("description", form) as string | undefined)?.trim();
  const coordinatesUnavailable = !!coordinateText && !data?.supports_coordinates;
  const descriptionUnavailable = !!descriptionText && !data?.supports_description;
  const editing = typeof dialog === "object" ? dialog : undefined;
  const editUnavailable = !!editing && !data?.supports_editing;
  const [previewBuildings, setPreviewBuildings] = useState<GateSettings["buildings"]>();
  const requestKey = useRef("");
  const inFlight = useRef(false);
  const reload = async () => {
    const settings = await apiFetch<GateSettings>(url);
    setData(settings);
    // Во время поэтапного обновления старый API игнорирует building_id.
    if (!settings.buildings) {
      const { items } = await loadAudienceBuildings();
      setPreviewBuildings(items.map(b => ({ id: b.id, name: b.name || b.code })));
    }
  };
  useEffect(() => { void reload().catch(e => setError(e instanceof Error ? e.message : "Ошибка загрузки")); }, []);

  function open(barrier?: Barrier) {
    setDialogError("");
    setDirty(false);
    requestKey.current = crypto.randomUUID();
    form.resetFields();
    if (barrier) {
      form.setFieldsValue({
        name: barrier.name, kind: barrierKind(barrier), building_id: barrier.building_id ?? undefined,
        coordinates: coordinatesLabel(barrier), description: barrier.description ?? "",
      });
    }
    setDialog(barrier ?? "create");
  }

  async function change(path: string, request: ApiRequest, inDialog = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const showError = inDialog ? setDialogError : setError;
    showError("");
    try {
      await apiFetch(path, request);
      if (inDialog) setDialog(undefined);
      await reload().catch(e => setError(e instanceof Error ? e.message : "Ошибка загрузки"));
    } catch (e) {
      showError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save() {
    const fields = await form.validateFields().catch(() => null);
    if (!fields || !dialog || editUnavailable || coordinatesUnavailable || descriptionUnavailable) return;
    const coordinates = parseBarrierCoordinates(String(fields.coordinates ?? ""));
    const description = (fields.description as string | undefined)?.trim();
    const body = {
      name: fields.name, kind: fields.kind,
      ...coordinates,
      ...(description ? { description } : {}),
      ...(barrierNeedsBuilding(fields.kind) ? { building_id: fields.building_id } : {}),
    };
    if (editing) await change(`${url}/${editing.id}/details`, { method: "PUT", body }, true);
    else await change(url, { method: "POST", idempotencyKey: requestKey.current, body }, true);
  }

  const buildings = sortBuildingOptions((data?.buildings ?? previewBuildings ?? []).map(b => ({ value: b.id, label: b.name })));
  const addresses = new Map(buildings.map(b => [b.value, b.label]));
  const location = (barrier: Barrier) => (barrier.building_id && addresses.get(barrier.building_id))
    || (parseBarrierCoordinates(barrier.location ?? "") ? "" : barrier.location);
  const query = search.trim().toLocaleLowerCase("ru");
  const visible = (data?.barriers ?? []).filter(barrier =>
    (!kind || barrierKind(barrier) === kind) &&
    `${barrier.name} ${location(barrier) ?? ""} ${coordinatesLabel(barrier)} ${barrier.description ?? ""}`.toLocaleLowerCase("ru").includes(query));
  return (
    <PageLayout title="Ограждения"
      actions={<Button type="primary" icon={<Plus aria-hidden />} disabled={busy} onClick={() => open()}>Добавить ограждение</Button>}
      filters={<Space wrap>
        <PageSearch aria-label="Поиск ограждений" placeholder="Название, местоположение или описание" value={search}
          onChange={event => setSearch(event.target.value)} />
        <Select prefix={<ListFilter aria-hidden />} aria-label="Тип ограждения" placeholder="Все типы" allowClear
          value={kind} onChange={setKind} options={kinds} />
      </Space>}>
      {error && <Alert type="error" message={error} />}
      <ConfigurableTable<Barrier> rowKey="id" storageKey="columns.registry.barriers" settingsPlacement="page"
        loading={!data && !error} dataSource={visible} scroll={{ x: 870 }}
        locale={{ emptyText: data?.barriers.length ? "По выбранным условиям ничего не найдено" : "Ограждений пока нет" }}
        columns={[
          { title: "Название", dataIndex: "name", render: (_, barrier) => {
            const address = location(barrier);
            const coordinates = coordinatesLabel(barrier);
            return <div className="flex min-w-0 flex-col items-start gap-0.5 [overflow-wrap:anywhere]">
              <Button type="link" className="h-auto min-h-6 max-w-full justify-start px-0 py-0 text-left font-semibold whitespace-normal"
                disabled={busy} onClick={() => open(barrier)}>{barrier.name}</Button>
              {address && normalizeLabel(address) !== normalizeLabel(barrier.name) &&
                <Typography.Text type="secondary" className="text-xs">{address}</Typography.Text>}
              {coordinates && <Typography.Text type="secondary" className="text-xs tabular-nums">{coordinates}</Typography.Text>}
              {barrier.description && <Typography.Text type="secondary" className="text-xs whitespace-pre-wrap">{barrier.description}</Typography.Text>}
            </div>;
          } },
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
      <CardDrawer open={!!dialog} title={editing ? "Редактирование ограждения" : "Новое ограждение"}
        onClose={() => setDialog(undefined)} closeDisabled={busy}
        hasUnsavedChanges={() => !!editing && dirty}
        footer={close => <Space wrap>
          <Button disabled={busy} onClick={close}>Отмена</Button>
          <Button type="primary" loading={busy} disabled={editUnavailable || (needsBuilding && !data?.buildings) || coordinatesUnavailable || descriptionUnavailable} onClick={() => void save()}>Сохранить</Button>
        </Space>}>
        {dialogError && <Alert type="error" message={dialogError} />}
        {editUnavailable && <Alert type="warning" message="Редактирование станет доступно после обновления сервера." />}
        <Form form={form} layout="vertical" onValuesChange={() => setDirty(true)}>
          <Form.Item name="name" label="Название" rules={required}><Input maxLength={300} /></Form.Item>
          <Form.Item name="kind" label="Тип ограждения" rules={required}>
            <Select options={kinds} onChange={() => form.setFieldsValue({ building_id: undefined })} />
          </Form.Item>
          {needsBuilding && (
            <Form.Item name="building_id" label="Здание" rules={required} preserve={false}
              extra={data && !data.buildings ? "Сохранение привязки станет доступно после обновления сервера." : undefined}>
              <Select showSearch optionFilterProp="label" placeholder="Выберите здание" options={buildings}
                loading={!data?.buildings && !previewBuildings && !error} notFoundContent="Здание не найдено" />
            </Form.Item>
          )}
          <Form.Item name="coordinates" label="Координаты"
            extra={coordinatesUnavailable ? "Сохранение координат станет доступно после обновления сервера." : "Широта, долгота"}
            rules={[{ validator: (_, value: string | undefined) => !value?.trim() || parseBarrierCoordinates(value)
              ? Promise.resolve()
              : Promise.reject(new Error("Укажите широту от −90 до 90 и долготу от −180 до 180 через запятую")) }]}>
            <Input placeholder="43.238949, 76.889709" maxLength={80} />
          </Form.Item>
          <Form.Item name="description" label="Описание"
            extra={descriptionUnavailable ? "Сохранение описания станет доступно после обновления сервера." : undefined}>
            <Input.TextArea rows={3} maxLength={1000} />
          </Form.Item>
        </Form>
      </CardDrawer>
    </PageLayout>
  );
}
