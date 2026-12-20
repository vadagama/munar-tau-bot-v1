import { loadAudienceBuildings, sortBuildingOptions } from "../lib/building-options";
import type { ConstructionPhase } from "../../../core/src/domains/registry/construction-phases";
import { formatBuildingAddress, formatPremisesAddress } from "../../../core/src/locales/registry";
import { Alert, List, Space, Tag, Typography } from "../display-ui";
import { FilterDate } from "../components/filter-date";
import { mapBuildings, resolveMapBuilding } from "./estate-map/buildings";
import { Link, useSearchParams } from "react-router-dom";
import { ListFilter, Link2, Pencil, Trash2, Unlink } from "lucide-react";
import { PageSearch } from "../components/page-controls";
import { LEGACY_CONSTRUCTION_PHASES, loadConstructionPhaseCatalog } from "../lib/construction-phases";
import { RegistryFilters, EMPTY_REGISTRY_FILTERS, filterRegistryRows, type RegistryFilterValues, type RegistrySection } from "./registry-filters";
import { ProcessOverview } from "../components/process-card";
import { REGISTRATION_REVIEWER_ROLES } from "../components/process-guidance";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { TelegramHandle } from "../components/telegram-handle";
import { usePageRefresh } from "../lib/use-page-refresh";
import { ActionPanel } from "./action-panel";
import { CardDrawer } from "./card-drawer";
import { useEffect, useRef, useState } from "react";
import { Modal, Popconfirm } from "../interactive-ui";
import { Form, Input, InputNumber, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { RowActionButton } from "../components/row-action-button";
import { ApiClientError, apiFetch } from "../lib/api";
import { formatDateTime } from "../lib/format-date";

type Row = Record<string, unknown>;
type Entity = "buildings" | "premises" | "persons" | "connections";
const KINDS = [
  { value: "apartment", label: "Квартира" },
  { value: "commercial", label: "Коммерческое помещение" },
  { value: "parking_slot", label: "Парковочное место" },
  { value: "storage", label: "Кладовка" },
];
const ROLES = [
  { value: "owner", label: "Собственник" },
  { value: "tenant", label: "Арендатор" },
  { value: "resident", label: "Проживающий" },
  { value: "other", label: "Уполномоченный пользователь" },
];
const LABELS: Record<string, string> = {
  buildings: "Здания",
  premises: "Помещения",
  persons: "Жители",
  connections: "Привязки помещений",
  full_name: "ФИО",
  phone_e164: "Телефон",
  telegram_username: "Telegram",
  name: "Название",
  construction_phase: "Очередь строительства",
  kind: "Тип",
  number: "Номер",
  role: "Отношение",
  status: "Состояние",
  basis: "Основание",
  created_at: "Дата",
  building_code: "Здание",
  premises_address: "Помещение",
  comment: "Служебная заметка",
  entrance: "Подъезд / секция",
  floor: "Этаж",
  processing_basis: "Основание обработки данных",
  source: "Источник сведений",
};
export const displayKind = (value: unknown) =>
  KINDS.find((x) => x.value === value)?.label ?? String(value ?? "");
export const displayRole = (value: unknown) =>
  ROLES.find((x) => x.value === value)?.label ?? String(value ?? "");
// Основание привязки (REG-02): в таблице и поиске — русские подписи, а не коды.
const BASES: Record<string, string> = {
  initial_registry: "Исходный реестр ОСИ",
  ownership: "Собственность",
  rent: "Аренда",
  family: "Семья",
  other: "Другое",
};
export const displayBasis = (value: unknown) =>
  BASES[String(value ?? "")] ?? String(value ?? "");
const ROLE_LABELS: Record<string, string> = {
  chairman: "Председатель", administrator: "Администратор", deputy: "Заместитель",
  executor: "Исполнитель", tech_admin: "Технический администратор", duty: "Дежурный",
  finance: "Финансы", doc_reviewer: "Проверяющий документов",
};
const STATUS: Record<string, string> = {
  active: "Действует",
  pending: "Не подтверждена",
  revoked: "Прекращена",
  archived: "Архив",
  needs_clarification: "Уточнение",
};
const REGISTRATION_STATES: Record<string, string> = {
  approved: "Зарегистрирован", pending_review: "Ожидает проверки", need_clarification: "Нужны уточнения",
  rejected: "Отказано", disputed: "Спор", withdrawn: "Отозвана", none: "Нет анкеты",
};
const linkedPremises = (row: Row): Row[] => Array.isArray(row.linked_premises) ? row.linked_premises : [];

// Каскадное необратимое удаление здания: подтверждение вводом названия
// и явный список последствий — защита соответствует цене ошибки.
function DeleteBuildingModal({ row, onClose, onDeleted }: {
  row: Row;
  onClose: () => void;
  onDeleted: () => Promise<void> | void;
}) {
  const name = String(row.name ?? row.code ?? "").trim();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name !== "" && confirm.trim() === name;
  return (
    <Modal
      open
      title={`Удаление здания «${name || "без названия"}»`}
      okText="Удалить безвозвратно"
      okButtonProps={{ danger: true, disabled: !ready, loading: busy }}
      cancelText="Отмена"
      onCancel={onClose}
      onOk={async () => {
        try {
          setBusy(true);
          setError(null);
          await apiFetch(`/v1/registry/buildings/${row.id}`, { method: "DELETE" });
          await onDeleted();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Не удалось удалить здание");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Typography.Text>Удаление необратимо. Будут удалены:</Typography.Text>
        <List
          size="small"
          dataSource={[
            "Все помещения здания",
            "Привязки жителей к помещениям",
            "Приглашения и анкеты регистрации",
          ]}
          renderItem={(item) => <List.Item style={{ paddingBlock: 2 }}>{item}</List.Item>}
        />
        <Typography.Text type="secondary">
          Обращения сохранятся без привязки к зданию. Удаление недоступно при активных аварийных сигналах.
        </Typography.Text>
        <Typography.Text>
          Для подтверждения введите название здания: <Typography.Text strong>{name}</Typography.Text>
        </Typography.Text>
        <Input
          aria-label="Подтверждение удаления"
          placeholder={name}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          autoComplete="off"
        />
        {error && <Alert type="error" showIcon message={error} />}
      </Space>
    </Modal>
  );
}
const residentPremisesAddress = (premise: Row) =>
  formatPremisesAddress(premise.building_name ?? premise.building_code, premise.kind, premise.number);

function ResidentPremises({ row }: { row: Row }) {
  const links = linkedPremises(row);
  if (!links.length) return <>Помещения не привязаны</>;
  return <Space direction="vertical" size="small">
    {links.map((premise, index) => (
      <div key={`${premise.id}:${premise.role}:${index}`}>
        <div>{residentPremisesAddress(premise)}</div>
        <Typography.Text type="secondary">
          {displayRole(premise.role)}{premise.status === "pending" ? " · Не подтверждена" : ""}
        </Typography.Text>
      </div>
    ))}
  </Space>;
}
// Удаление жителя = удаление его основной анкеты (ADR-16): доступ закрывается
// необратимо, поэтому требуются основание и ключ идемпотентности; сервер ещё раз
// проверяет полномочия и версию анкеты (registration.manage).
function DeleteResidentModal({ row, onClose, onDeleted }: {
  row: Row;
  onClose: () => void;
  onDeleted: () => Promise<void> | void;
}) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deleteKey = useRef(crypto.randomUUID());
  const submit = async () => {
    try {
      const values = await form.validateFields();
      setBusy(true);
      setError(null);
      await apiFetch(`/v1/registrations/${row.registration_id}/manage`, {
        method: "POST",
        idempotencyKey: deleteKey.current,
        body: { operation: "delete", expected_version: row.registration_version, reason: values.reason },
      });
      await onDeleted();
      onClose();
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={`Удаление жителя: ${String(row.full_name ?? "")}`}
      okText="Удалить"
      okButtonProps={{ danger: true, loading: busy }}
      cancelText="Отмена"
      onCancel={onClose}
      onOk={() => void submit()}
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <ProcessOverview guidance={{
          title: "Нужно подтвердить прекращение доступа",
          description: "Проверьте человека и основание удаления. Сохранение прекратит доступ, роли и связи; обращения и история сохранятся.",
          waitingFor: REGISTRATION_REVIEWER_ROLES,
        }} />
        <Alert showIcon type="warning" message="Доступ к боту и кабинету закроется. Связи с помещениями и служебные роли прекратятся. История обращений и операций сохранится." />
        <Form name="resident-delete" form={form} layout="vertical">
          <Form.Item
            name="reason"
            label="Основание удаления"
            rules={[{ required: true, whitespace: true, message: "Укажите основание" }]}
          >
            <Input.TextArea maxLength={300} />
          </Form.Item>
        </Form>
        {error && <Alert type="error" showIcon message={error} />}
      </Space>
    </Modal>
  );
}
export function RegistryPage({ users, section = "premises" }: { users?: "residents" | "staff"; section?: RegistrySection }) {
  const [entityQuery, setEntityQuery] = useSearchParams();
  const entity: Entity = users ? "persons" : section;
  const [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<Row | null | undefined>(undefined),
    [saving, setSaving] = useState(false),
    [deleting, setDeleting] = useState<string | null>(null),
    [deleteBuilding, setDeleteBuilding] = useState<Row | null>(null),
    [deleteResident, setDeleteResident] = useState<Row | null>(null),
    [buildings, setBuildings] = useState<Row[]>([]),
    [premises, setPremises] = useState<Row[]>([]),
    [persons, setPersons] = useState<Row[]>([]);
  const [phases, setPhases] = useState<ConstructionPhase[]>([]);
  const phaseNames = new Map(phases.map(({ id, name }) => [id, name]));
  const phaseName = (id: unknown) => id == null ? "Не указана" : phaseNames.get(Number(id)) ?? `${id}-я очередь`;
  const [residentSearch, setResidentSearch] = useState("");
  const [staffSearch, setStaffSearch] = useState("");
  const [registrationState, setRegistrationState] = useState<string>();
  const [residentBuilding, setResidentBuilding] = useState<string>();
  const [registeredFrom, setRegisteredFrom] = useState("");
  const [registeredTo, setRegisteredTo] = useState("");
  const [manualFilters, setFilters] = useState<RegistryFilterValues>(EMPTY_REGISTRY_FILTERS);
  const corpusCode = entity === "premises" || entity === "connections" ? entityQuery.get("corpus") : null;
  const corpus = mapBuildings.find(item => item.code === corpusCode);
  const mapBuildingId = resolveMapBuilding(corpus, buildings);
  const filters = corpusCode ? { ...manualFilters, building: mapBuildingId } : manualFilters;
  const [form] = Form.useForm();
  const [recovery, setRecovery] = useState<Row | null>(null),
    [pending, setPending] = useState<Row[]>([]);
  const [recoveryForm] = Form.useForm();
  const [unlink, setUnlink] = useState<Row | null>(null),
    [unlinkSaving, setUnlinkSaving] = useState(false),
    [unlinkError, setUnlinkError] = useState<string | null>(null);
  const [unlinkForm] = Form.useForm();
  const openRecovery = async (row: Row) => {
    try {
      setPending(
        (await apiFetch<{ items: Row[] }>("/v1/registrations")).items.filter(
          (r) =>
            ["pending_review", "need_clarification"].includes(String(r.state)),
        ),
      );
      setEditing(undefined);
      recoveryForm.resetFields();
      setRecovery(row);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    }
  };
  const recover = async () => {
    try {
      const values = await recoveryForm.validateFields();
      setSaving(true);
      await apiFetch(`/v1/registry/persons/${recovery!.id}/telegram-recovery`, {
        method: "POST",
        body: values,
      });
      setRecovery(null);
      await load();
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // Отвязка (REG-11): прекращение связи с причиной; сервер проверяет
  // права (registry.write) и каскад для собственника.
  const openUnlink = (row: Row) => {
    unlinkForm.resetFields();
    setUnlinkError(null);
    setUnlink(row);
  };
  const submitUnlink = async () => {
    if (!unlink) return;
    try {
      const values = await unlinkForm.validateFields();
      setUnlinkSaving(true);
      setUnlinkError(null);
      await apiFetch(`/v1/registry/connections/${unlink.id}`, {
        method: "PATCH",
        body: { status: "revoked", revoked_reason: values.revoked_reason },
      });
      setUnlink(null);
      await load();
    } catch (e) {
      if (e instanceof Error) setUnlinkError(e.message);
    } finally {
      setUnlinkSaving(false);
    }
  };

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      const [data, b, p, n, connections, phaseList] = await Promise.all([
        apiFetch<{ items: Row[] }>(`/v1/registry/${users === "staff" ? "staff" : entity}`),
        users ? loadAudienceBuildings() : apiFetch<{ items: Row[] }>("/v1/registry/buildings"),
        apiFetch<{ items: Row[] }>("/v1/registry/premises"),
        users === "residents" ? undefined : apiFetch<{ items: Row[] }>("/v1/registry/persons"),
        users === "residents" ? apiFetch<{ items: Row[] }>("/v1/registry/connections") : undefined,
        !users ? loadConstructionPhaseCatalog() : undefined,
      ]);
      const buildingIds = new Set(b.items.map(building => building.id));
      const availablePremises = users ? p.items.filter(premise => buildingIds.has(premise.building_id)) : p.items;
      if (users === "residents") {
        const premisesById = new Map(availablePremises.map(premise => [premise.id, premise]));
        const pendingByPerson = new Map<unknown, Row[]>();
        // Подтверждённые связи приходят в карточке человека. Связь из реестра
        // видна здесь, только когда её помещение тоже доступно пользователю.
        for (const connection of connections?.items ?? []) {
          if (connection.status !== "pending") continue;
          const premise = premisesById.get(connection.premises_id);
          if (!premise) continue;
          const pending = pendingByPerson.get(connection.person_id) ?? [];
          pending.push({ ...premise, role: connection.role, status: connection.status });
          pendingByPerson.set(connection.person_id, pending);
        }
        setRows(data.items.filter(row => !(row.staff_roles as string[] | undefined)?.length).map(row => {
          const linked = linkedPremises(row).filter(premise => buildingIds.has(premise.building_id));
          const pending = (pendingByPerson.get(row.id) ?? []).filter(premise =>
            !linked.some(existing => existing.id === premise.id && existing.role === premise.role)
          );
          return { ...row, linked_premises: [...linked, ...pending] };
        }));
      } else {
        setRows(data.items);
      }
      const nextPhases = phaseList?.items ?? LEGACY_CONSTRUCTION_PHASES;
      setPhases(nextPhases);
      setFilters(current => typeof current.phase === "number" && !nextPhases.some(item => item.id === current.phase)
        ? { ...current, phase: "all" }
        : current);
      setBuildings(b.items);
      setPremises(availablePremises);
      setPersons(n?.items ?? data.items);
      setLoadFailed(false);
    } catch (e) {
      setLoadFailed(true);
      setError(e instanceof ApiClientError && e.status === 429
        ? "Слишком много запросов к кабинету. Реестр обновится автоматически."
        : e instanceof Error ? e.message : "Ошибка загрузки");
    } finally {
      setBusy(false);
    }
  };
  usePageRefresh(load, !busy && !saving);
  useEffect(() => {
    void load();
  }, [entity]);
  const open = (row: Row | null) => {
    form.resetFields();
    form.setFieldsValue(
      row ?? {
        status: "pending",
        basis: "ownership",
        kind: "apartment",
        role: "owner",
      },
    );
    form.setFields(Object.keys(form.getFieldsValue(true)).map(name => ({ name, touched: false })));
    setEditing(row);
  };
  const openedEntity = useRef<string | null>(null);
  useEffect(() => {
    const id = entityQuery.get("entity");
    if (!id) { openedEntity.current = null; return; }
    if (openedEntity.current === id) return;
    const row = rows.find(row => row.id === id);
    if (row) { openedEntity.current = id; open(row); }
  }, [rows, entity, entityQuery]);
  const options = (data: Row[], label: (r: Row) => string) =>
    data.map((r) => ({ value: String(r.id), label: label(r) }));
  const save = async () => {
    try {
      const values = await form.validateFields();
      if (entity === "buildings") values.construction_phase ??= null;
      setSaving(true);
      setError(null);
      await apiFetch(
        `/v1/registry/${entity}${editing?.id ? `/${editing.id}` : ""}`,
        { method: editing?.id ? "PATCH" : "POST", body: values },
      );
      setEditing(undefined);
      await load();
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const keys =
    entity === "buildings"
      ? ["name", "construction_phase"]
      : entity === "premises"
        ? ["building_code", "kind", "number", "entrance", "floor", "status"]
        : entity === "persons"
          ? users
            ? ["full_name", "phone_e164", "telegram_username", "comment"]
            : ["full_name", "phone_e164", "comment"]
          : ["full_name", "phone_e164", "premises_address", "role", "basis", "created_at", "status"];
  const remove = async (row: Row) => {
    try {
      setDeleting(String(row.id));
      setError(null);
      await apiFetch(`/v1/registry/${entity}/${row.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally {
      setDeleting(null);
    }
  };
  const canDelete = entity === "buildings" || entity === "premises";
  const deleteHint = entity === "buildings"
    ? "Удалится дом вместе со всеми помещениями, связями, приглашениями и анкетами. Обращения сохранятся без привязки. Удаление недоступно при активных аварийных сигналах."
    : "Удалятся связи, приглашения и анкеты помещения. Обращения сохранятся без привязки.";
  const renderActions = (row: Row) => (
    <div className="ui-row-actions">
      <RowActionButton label="Изменить" icon={Pencil} onClick={() => open(row)} />
      {entity === "connections" && ["active", "pending"].includes(String(row.status)) && (
        <RowActionButton label="Отвязать" icon={Unlink} danger onClick={() => openUnlink(row)} />
      )}
      {entity === "persons" && (
        <RowActionButton label="Восстановить Telegram" icon={Link2} onClick={() => void openRecovery(row)} />
      )}
      {canDelete && entity === "buildings" && (
        <RowActionButton label="Удалить" icon={Trash2} danger onClick={() => setDeleteBuilding(row)} />
      )}
      {users === "residents" && Boolean(row.can_manage) && (
        <RowActionButton label="Удалить" icon={Trash2} danger onClick={() => setDeleteResident(row)} />
      )}
      {canDelete && entity === "premises" && (
        <Popconfirm
          title="Удалить без возможности восстановления?"
          description={deleteHint}
          okText="Удалить"
          cancelText="Отмена"
          okButtonProps={{ danger: true, loading: deleting === String(row.id) }}
          onConfirm={() => void remove(row)}
        >
          <RowActionButton label="Удалить" icon={Trash2} danger />
        </Popconfirm>
      )}
    </div>
  );
  const personById = new Map(persons.map(row => [row.id, row]));
  const recordLink = (path: string, id: unknown, label: string) =>
    typeof id === "string" && id
      ? <Link className="inline-block" to={`${path}?${new URLSearchParams({ entity: id, entity_page: "1" })}`}>{label}</Link>
      : label;
  const connectionResident = (row: Row) => {
    const name = String(row.full_name ?? "—");
    const roles = personById.get(row.person_id)?.staff_roles;
    return Array.isArray(roles) && roles.length ? name : recordLink("/users/residents", row.person_id, name);
  };
  const connectionPremises = (row: Row) => recordLink("/registry/premises", row.premises_id,
    formatPremisesAddress(row.building_name ?? row.building_code, row.kind, row.number) || "—");
  const columns = [
    ...(users === "staff" ? [{ title: "Роли", dataIndex: "staff_roles", render: (roles: string[]) => roles.map(role => ROLE_LABELS[role] ?? role).join(", ") }] : []),
    ...keys.filter(key => entity !== "premises" || !["entrance", "floor"].includes(key)).map((key) => ({
      title: LABELS[key],
      dataIndex: key === "premises_address" ? undefined : key,
      key,
      render: (v: unknown, row: Row) =>
        key === "premises_address" ? connectionPremises(row)
        : key === "full_name" && entity === "connections" ? connectionResident(row)
        : key === "construction_phase" ? (
          phaseName(v)
        ) : key === "name" && entity === "buildings" ? (
          formatBuildingAddress(v ?? row.code)
        ) : key === "building_code" ? (
          formatBuildingAddress(row.building_name ?? v ?? "—")
        ) : key === "kind" ? (
          displayKind(v)
        ) : key === "role" ? (
          displayRole(v)
        ) : key === "basis" ? (
          displayBasis(v)
        ) : key === "created_at" ? (
          formatDateTime(v)
        ) : key === "telegram_username" ? (
          <TelegramHandle username={v} />
        ) : key === "status" ? (
          <Tag>{STATUS[String(v)] ?? String(v)}</Tag>
        ) : (
          String(v ?? "—")
        ),
    })),
    ...(users === "residents" ? [
      { title: "Статус регистрации", key: "registration_state", dataIndex: "registration_state",
        render: (value: unknown) => <Tag>{REGISTRATION_STATES[String(value ?? "none")] ?? String(value)}</Tag> },
      { title: "Привязанные помещения", key: "linked_premises", render: (_: unknown, row: Row) => <ResidentPremises row={row} /> },
    ] : []),
    {
      title: "Действия",
      key: "actions",
      rowActions: true as const,
      render: (_: unknown, row: Row) => renderActions(row),
    },
  ];
  const field = (key: string, required = true) => (
    <Form.Item
      key={key}
      name={key}
      label={LABELS[key]}
      rules={required ? [{ required: true, message: "Заполните поле" }] : []}
    >
      <Input maxLength={300} />
    </Form.Item>
  );
  const buildingById = new Map(buildings.map(row => [row.id, row]));
  const directoryRows = rows.map(row => {
    const building = buildingById.get(row.building_id);
    const person = personById.get(row.person_id);
    return { ...row, building_code: row.building_code ?? building?.name ?? building?.code,
      building_name: building?.name, construction_phase: row.construction_phase ?? building?.construction_phase,
      construction_phase_name: phaseName(row.construction_phase ?? building?.construction_phase),
      phone_e164: row.phone_e164 ?? person?.phone_e164 };
  });
  const visibleRows = users === "residents" ? rows.filter(row => {
    const links = linkedPremises(row);
    const search = residentSearch.trim().toLocaleLowerCase("ru-RU");
    const searchable = [row.full_name, row.phone_e164, row.telegram_username ? `@${row.telegram_username}` : "",
      ...links.flatMap(premise => [residentPremisesAddress(premise), displayRole(premise.role)])].join(" ").toLocaleLowerCase("ru-RU");
    const date = row.registered_at ? new Date(String(row.registered_at)).toLocaleDateString("en-CA", { timeZone: "Asia/Almaty" }) : "";
    return (!search || searchable.includes(search))
      && (!registrationState || (row.registration_state ?? "none") === registrationState)
      && (!residentBuilding || links.some(p => p.building_id === residentBuilding))
      && (!registeredFrom || !!date && date >= registeredFrom)
      && (!registeredTo || !!date && date <= registeredTo);
  }) : users === "staff" ? rows.filter(row => {
    const search = staffSearch.trim().toLocaleLowerCase("ru-RU");
    if (!search) return true;
    const roles = (row.staff_roles as string[] | undefined) ?? [];
    const searchable = [row.full_name, row.phone_e164, row.telegram_username ? `@${row.telegram_username}` : "", row.comment,
      ...roles.map(role => ROLE_LABELS[role] ?? role)].join(" ").toLocaleLowerCase("ru-RU");
    return searchable.includes(search);
  }) : users ? rows : filterRegistryRows(corpusCode && !mapBuildingId ? [] : directoryRows, filters, KINDS, ROLES, STATUS, BASES, section);
  return (
    <PageLayout title={users === "staff" ? "Сотрудники" : users ? "Жители" : LABELS[entity]}
      extra={corpusCode && <Link to={"/registry/map?corpus=" + encodeURIComponent(corpusCode)}>← На карту</Link>}
      actions={users !== "staff" ? <Button type="primary" onClick={() => open(null)}>Добавить запись</Button> : null}
      filters={users === "residents" ? <Space wrap>
        <PageSearch aria-label="Поиск жителей" placeholder="ФИО, телефон, Telegram или адрес" value={residentSearch}
          onChange={e => setResidentSearch(e.target.value)} />
        <Select prefix={<ListFilter aria-hidden />} aria-label="Статус регистрации" placeholder="Все статусы" allowClear value={registrationState}
          onChange={setRegistrationState} style={{ width: 230 }}
          options={Object.entries(REGISTRATION_STATES).map(([value, label]) => ({ value, label }))} />
        <Select prefix={<ListFilter aria-hidden />} aria-label="Фильтр по зданию" placeholder="Все здания" allowClear showSearch optionFilterProp="label"
          value={residentBuilding} onChange={setResidentBuilding} style={{ width: 210 }}
          options={sortBuildingOptions(options(buildings, b => String(b.name || b.code)))} />
        <FilterDate label="Период регистрации с" value={registeredFrom}
          onChange={setRegisteredFrom} />
        <FilterDate label="Период регистрации по" value={registeredTo}
          onChange={setRegisteredTo} />
      </Space> : users === "staff" ? <Space wrap>
        <PageSearch aria-label="Поиск сотрудников" placeholder="ФИО, телефон, Telegram или роль" value={staffSearch}
          onChange={e => setStaffSearch(e.target.value)} />
      </Space> : !users && <RegistryFilters section={section} values={filters}
        onChange={values => {
          if (corpusCode && values.building !== filters.building) {
            const next = new URLSearchParams(entityQuery);
            next.delete("corpus");
            setEntityQuery(next, { replace: true });
          }
          setFilters(values);
        }} buildings={buildings} kinds={KINDS} roles={ROLES} statuses={STATUS} phases={phases} />}>

      {corpusCode && !busy && !error && !mapBuildingId && <Alert type="info" showIcon
        message={`Корпус ${corpus?.address || corpusCode}: нет однозначного соответствия в доступном реестре зданий.`} />}
      {error && editing === undefined && !recovery && (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError(null)}
        />
      )}

      <ConfigurableTable storageKey={`columns.registry.${users ?? "registry"}.${entity}`} onMobileRowClick={row => open(row)} settingsPlacement="page"
        rowKey="id"
        loading={busy}
        dataSource={visibleRows}
        columns={columns}
        mobileRender={row => <div className="mobile-summary">
          <Typography.Text strong>{entity === "connections" ? connectionResident(row)
            : String(row.full_name ?? row.name ?? formatPremisesAddress(row.building_name ?? row.building_code, row.kind, row.number))}</Typography.Text>
          {users === "residents" && <Tag>{REGISTRATION_STATES[String(row.registration_state ?? "none")] ?? String(row.registration_state)}</Tag>}
          {row.phone_e164 != null && <div>{String(row.phone_e164)}</div>}
          {row.telegram_username != null && <TelegramHandle username={row.telegram_username} />}
          {users === "residents" && <ResidentPremises row={row} />}
          {row.comment ? <Typography.Paragraph>{String(row.comment)}</Typography.Paragraph> : null}
          {entity === "buildings" && <Typography.Text type="secondary">{row.construction_phase == null ? "Очередь не указана" : phaseName(row.construction_phase)}</Typography.Text>}
          {entity === "connections" && <><div>{connectionPremises(row)}</div><div>{displayRole(row.role)} · {displayBasis(row.basis)}</div><Typography.Text type="secondary">{formatDateTime(row.created_at)}</Typography.Text></>}
          {users !== "residents" && row.status != null && <div><Tag>{STATUS[String(row.status)] ?? String(row.status)}</Tag></div>}
          <div className="mobile-summary__actions">{renderActions(row)}</div>
        </div>}
        scroll={{ x: users === "residents" ? 1500 : 900 }}
        batchSize={20}
        locale={{ emptyText: rows.length ? "По выбранным условиям ничего не найдено"
          : loadFailed ? "Не удалось загрузить записи" : "Записей пока нет" }}
      />
      {deleteBuilding && (
        <DeleteBuildingModal
          row={deleteBuilding}
          onClose={() => setDeleteBuilding(null)}
          onDeleted={async () => { await load(); }}
        />
      )}
      <Modal
        title="Отвязать помещение"
        open={unlink !== null}
        okText="Отвязать"
        okButtonProps={{ danger: true, loading: unlinkSaving }}
        cancelText="Отмена"
        onCancel={() => { if (!unlinkSaving) setUnlink(null); }}
        onOk={() => void submitUnlink()}
      >
        {unlink !== null && (
          <Form form={unlinkForm} layout="vertical" onFinish={() => void submitUnlink()}>
            <Typography.Paragraph>
              Прекратить привязку «{String(unlink.full_name ?? "")}» к помещению
              {" "}{formatPremisesAddress(unlink.building_name ?? unlink.building_code, unlink.kind, unlink.number)}?
              Пользователь потеряет доступ к помещению, получит уведомление, а действие сохранится в журнале.
            </Typography.Paragraph>
            {unlink.role === "owner" && (
              <Typography.Paragraph>
                Связи других пользователей, подтверждённые этим собственником, и их приглашения также будут прекращены.
              </Typography.Paragraph>
            )}
            {unlinkError && <Alert type="error" showIcon message={unlinkError} style={{ marginBottom: 16 }} />}
            <Form.Item
              name="revoked_reason"
              label="Причина отвязки"
              rules={[{ required: true, message: "Укажите причину отвязки" }]}
            >
              <Input.TextArea maxLength={300} />
            </Form.Item>
          </Form>
        )}
      </Modal>
      {deleteResident && (
        <DeleteResidentModal
          row={deleteResident}
          onClose={() => setDeleteResident(null)}
          onDeleted={async () => { await load(); }}
        />
      )}
      <CardDrawer
        presentation={entityQuery.get("entity_page") === "1" ? "page" : "drawer"}
        open={editing !== undefined || !!recovery}
        title={recovery ? "Восстановление Telegram" : `${editing ? "Изменить" : "Добавить"}: ${users === "staff" ? "Сотрудники" : LABELS[entity]}`}
        closeDisabled={saving}
        hasUnsavedChanges={() => form.isFieldsTouched()}
        onClose={() => { setEditing(undefined); setRecovery(null); if (entityQuery.get("entity_page") === "1") { openedEntity.current = null; setEntityQuery({}); } }}
        footer={editing !== undefined ? ((close: () => void) => (
          <Space style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button disabled={saving} onClick={close}>Отмена</Button>
            <Button type="primary" loading={saving} onClick={() => void save()}>
              Сохранить
            </Button>
          </Space>
        )) : undefined}
      >
        {error && editing !== undefined && !recovery && <Alert type="error" showIcon message={error} />}
        {editing !== undefined && <Form name="registry-record" form={form} layout="vertical">
          {entity === "buildings" && (
            <>
              {field("name")}
              <Form.Item name="construction_phase" label={LABELS.construction_phase}>
                <Select allowClear placeholder="Не указана" options={phases.map(({ id, name }) => ({ value: id, label: name }))} />
              </Form.Item>
            </>
          )}
          {entity === "premises" && (
            <>
              <Form.Item
                name="building_id"
                label="Здание"
                rules={[{ required: true }]}
              >
                <Select options={sortBuildingOptions(options(buildings, b => String(b.name || b.code)))} />
              </Form.Item>
              <Form.Item
                name="kind"
                label="Тип помещения"
                rules={[{ required: true }]}
              >
                <Select options={KINDS} />
              </Form.Item>
              {field("number")}
              {["entrance", "floor"].map((key) => (
                <Form.Item key={key} name={key} label={LABELS[key]}>
                  <InputNumber precision={0} />
                </Form.Item>
              ))}
            </>
          )}
          {entity === "persons" && (
            <>
              {field("full_name")}
              {field("phone_e164")}
              {field("comment", false)}
              {!editing && (
                <>
                  <Form.Item
                    name="premises_id"
                    label="Помещение"
                    rules={[{ required: true }]}
                  >
                    <Select
                      showSearch
                      optionFilterProp="label"
                      options={options(
                        premises,
                        (r) =>
                          formatPremisesAddress(r.building_name || r.building_code, r.kind, r.number),
                      )}
                    />
                  </Form.Item>
                  {field("source")}
                  {field("processing_basis")}
                </>
              )}
            </>
          )}
          {entity === "connections" && (
            <>
              <Form.Item
                name="person_id"
                label="Человек"
                rules={[{ required: true }]}
              >
                <Select
                  disabled={!!editing}
                  showSearch
                  optionFilterProp="label"
                  options={options(persons, (r) => String(r.full_name))}
                />
              </Form.Item>
              <Form.Item
                name="premises_id"
                label="Помещение"
                rules={[{ required: true }]}
              >
                <Select
                  disabled={!!editing}
                  showSearch
                  optionFilterProp="label"
                  options={options(
                    premises,
                    (r) =>
                      formatPremisesAddress(r.building_name || r.building_code, r.kind, r.number),
                  )}
                />
              </Form.Item>
              <Form.Item
                name="role"
                label="Отношение"
                rules={[{ required: true }]}
              >
                <Select options={ROLES} />
              </Form.Item>
              <Form.Item
                name="basis"
                label="Основание"
                rules={[{ required: true }]}
              >
                <Select
                  options={[
                    { value: "initial_registry", label: "Исходный реестр ОСИ" },
                    { value: "ownership", label: "Собственность" },
                    { value: "rent", label: "Аренда" },
                    { value: "family", label: "Семья" },
                    { value: "other", label: "Другое" },
                  ]}
                />
              </Form.Item>
              <Form.Item name="status" label="Состояние">
                <Select
                  options={Object.entries(STATUS)
                    .filter(([v]) => v !== "archived" && v !== "needs_clarification")
                    .map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate>
                {() =>
                  form.getFieldValue("status") === "revoked" ? (
                    <Form.Item
                      name="revoked_reason"
                      label="Причина прекращения"
                      rules={[{ required: true }]}
                    >
                      <Input.TextArea />
                    </Form.Item>
                  ) : null
                }
              </Form.Item>
            </>
          )}
        </Form>}
      <ActionPanel
        full
        form={recoveryForm}
        error={error}
        title={`Восстановление Telegram: ${recovery?.full_name ?? ""}`}
        open={!!recovery}
        onCancel={() => setRecovery(null)}
        onOk={() => void recover()}
        busy={saving}
        okText="Перенести привязку"
      >
        <ProcessOverview guidance={{
          title: "Нужно проверить личность и новую анкету",
          description: "Проверьте личность вне системы. Выберите анкету с нового Telegram и укажите, как проверена личность. Прежняя привязка и все прежние сеансы будут отозваны. История, идентификатор человека и роли сохранятся.",
          waitingFor: "Администратор, председатель ОСИ или техадминистратор",
        }} />
        <Form name="registry-recovery" form={recoveryForm} layout="vertical">
          <Form.Item
            name="registration_id"
            label="Анкета с нового Telegram"
            rules={[{ required: true }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={pending.map((r) => {
                const draft = r.draft as Row;
                return {
                  value: String(r.id),
                  label: `${draft.full_name} · ${draft.phone_e164}`,
                };
              })}
            />
          </Form.Item>
          <Form.Item
            name="verified_basis"
            label="Как проверены личность и новый Telegram-аккаунт"
            rules={[{ required: true }]}
          >
            <Input.TextArea maxLength={300} />
          </Form.Item>
        </Form>
      </ActionPanel>
      </CardDrawer>

    </PageLayout>
  );
}
