import type { ConstructionPhase, ConstructionPhaseList } from "../../../core/src/domains/registry/construction-phases";
import { formatBuildingAddress } from "../../../core/src/locales/registry";
import { Alert, Descriptions, Space } from "../display-ui";
import { ListFilter, Pencil, Trash2 } from "lucide-react";
import { PageSearch } from "../components/page-controls";
import { useEffect, useRef, useState } from "react";
import { CardDrawer } from "./card-drawer";
import { Input, Select } from "../forms-ui";
import { Modal } from "../interactive-ui";
import { Button } from "../components/cabinet-button";
import { RowActionButton } from "../components/row-action-button";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { LEGACY_CONSTRUCTION_PHASES, loadConstructionPhaseCatalog } from "../lib/construction-phases";
import { apiFetch } from "@munar/client/api";
import { matchesPhase, phaseOptions, type PhaseFilter, type RegistryRow } from "./registry-filters";

export function summarizePhases(phases: ConstructionPhase[], buildings: RegistryRow[], premises: RegistryRow[]) {
  return [...phases, { id: null, name: "Не указана" }].map(({ id: phase, name }) => {
    const members = buildings.filter(building => (building.construction_phase ?? null) === phase);
    const ids = new Set(members.map(building => building.id));
    return {
      id: phase ?? "unassigned", phase,
      name,
      buildings: members.map(building => formatBuildingAddress(building.name || building.code)).join(", ") || "Нет зданий",
      building_count: members.length,
      premises_count: premises.filter(premise => ids.has(premise.building_id)).length,
    };
  });
}

type PhaseRow = ReturnType<typeof summarizePhases>[number];

export function RegistryPhasesPage() {
  const [selected, setSelected] = useState<PhaseRow["id"]>();
  const [catalog, setCatalog] = useState<ConstructionPhaseList>({ items: [], can_edit: false });
  const [action, setAction] = useState<{ kind: "rename" | "delete"; row: PhaseRow }>();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [legacyCatalog, setLegacyCatalog] = useState(false);
  const [buildings, setBuildings] = useState<RegistryRow[]>([]);
  const [premises, setPremises] = useState<RegistryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [search, setSearch] = useState("");
  const [phase, setPhase] = useState<PhaseFilter>("all");
  const [occupancy, setOccupancy] = useState<string>();
  const generation = useRef(0);
  const load = async () => {
    const current = ++generation.current;
    setBusy(true);
    setError(undefined);
    try {
      const [b, p, phaseList] = await Promise.all([
        apiFetch<{ items: RegistryRow[] }>("/v1/registry/buildings"),
        apiFetch<{ items: RegistryRow[] }>("/v1/registry/premises"),
        loadConstructionPhaseCatalog(),
      ]);
      if (current !== generation.current) return;
      const phases = phaseList ?? { items: LEGACY_CONSTRUCTION_PHASES, can_edit: false };
      setLegacyCatalog(!phaseList);
      setCatalog(phases);
      setPhase(filter => typeof filter === "number" && !phases.items.some(item => item.id === filter) ? "all" : filter);
      setBuildings(b.items);
      setPremises(p.items);
    } catch (e) {
      if (current === generation.current) setError(e instanceof Error ? e.message : "Ошибка загрузки");
    } finally {
      if (current === generation.current) setBusy(false);
    }
  };
  useEffect(() => { void load(); return () => { generation.current++; }; }, []);
  usePageRefresh(load, !busy && !saving);
  const openAction = (kind: "rename" | "delete", row: PhaseRow) => {
    setName(row.name);
    setActionError(undefined);
    setAction({ kind, row });
  };
  const saveAction = async () => {
    if (!action || saving) return;
    setSaving(true);
    setActionError(undefined);
    try {
      await apiFetch(`/v1/registry/phases/${action.row.id}`, action.kind === "rename"
        ? { method: "PATCH", body: { name: name.trim() } }
        : { method: "DELETE" });
      setAction(undefined);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };
  const query = search.trim().toLocaleLowerCase("ru-RU");
  const summary = summarizePhases(catalog.items, buildings, premises);
  const selectedRow = summary.find(row => row.id === selected);
  const rows = summary.filter(row =>
    matchesPhase(row.phase, phase) && (!query || `${row.name} ${row.buildings}`.toLocaleLowerCase("ru-RU").includes(query))
      && (!occupancy || (occupancy === "filled" ? row.building_count > 0 : row.building_count === 0)),
  );
  return <PageLayout title="Очереди" filters={<Space wrap>
    <PageSearch aria-label="Поиск очередей" allowClear placeholder="Очередь, здание или адрес" value={search}
      onChange={event => { setSearch(event.target.value); }} />
    <Select prefix={<ListFilter aria-hidden />} aria-label="Фильтр по очереди строительства" value={phase} options={phaseOptions(catalog.items)}
      onChange={value => { setPhase(value); }} style={{ width: 180 }} />
    <Select prefix={<ListFilter aria-hidden />} aria-label="Наличие зданий" allowClear placeholder="Все очереди по составу" value={occupancy}
      onChange={value => { setOccupancy(value); }} style={{ width: 230 }}
      options={[{ value: "filled", label: "Есть здания" }, { value: "empty", label: "Без зданий" }]} />
  </Space>}>

    {legacyCatalog && !error && <Alert type="info" showIcon message="Редактирование очередей станет доступно после обновления сервера" />}
    {error && <Alert type="error" showIcon message={error} />}
    <ConfigurableTable storageKey="columns.registry.phases" onMobileRowClick={row => setSelected(row.id)} settingsPlacement="page" rowKey="id" loading={busy}
      dataSource={error && !buildings.length ? [] : rows} scroll={{ x: 800 }} batchSize={20}
      locale={{ emptyText: error ? "Данные не загружены" : "По выбранным условиям ничего не найдено" }} columns={[
        { title: "Очередь", dataIndex: "name", render: (name, row) => <Button type="link" onClick={() => setSelected(row.id)}>{name}</Button> },
        { title: "Помещений", dataIndex: "premises_count" },
        ...(catalog.can_edit ? [{
          title: "Действия", key: "actions", rowActions: true as const, render: (_: unknown, row: PhaseRow) => row.phase !== null && <div className="ui-row-actions">
            <RowActionButton label="Изменить" icon={Pencil} disabled={busy || saving} onClick={() => openAction("rename", row)} />
            <RowActionButton label="Удалить" icon={Trash2} danger disabled={busy || saving} onClick={() => openAction("delete", row)} />
          </div>,
        }] : []),
      ]} />
    <CardDrawer open={!!selectedRow} title={selectedRow?.name} onClose={() => setSelected(undefined)}>
      {selectedRow && <Descriptions column={1} layout="vertical" items={[
        {key:"buildings",label:"Состав зданий",children:selectedRow.buildings},
        {key:"count",label:"Зданий",children:selectedRow.building_count},
        {key:"premises",label:"Помещений",children:selectedRow.premises_count},
      ]} />}
    </CardDrawer>
    <Modal open={!!action} title={action?.kind === "delete" ? `Удалить «${action.row.name}»?` : "Изменить очередь"}
      okText={action?.kind === "delete" ? "Удалить очередь" : "Сохранить"}
      okButtonProps={{ danger: action?.kind === "delete", disabled: saving || (action?.kind === "rename" && (!name.trim() || name.trim() === action.row.name)) }}
      confirmLoading={saving}
      onCancel={() => { if (!saving) setAction(undefined); }}
      onOk={() => void saveAction()}>
      {actionError && <Alert type="error" showIcon message={actionError} />}
      {action?.kind === "rename" && <Input aria-label="Название очереди" value={name}
        maxLength={120} disabled={saving} onChange={event => setName(event.target.value)} />}
      {action?.kind === "delete" && <p>Зданий в очереди: {action.row.building_count}. После удаления они перейдут в группу «Не указана».</p>}
    </Modal>
  </PageLayout>;
}
