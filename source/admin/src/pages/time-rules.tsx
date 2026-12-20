import { APPLICATION_PROCESSING_RULES } from "../../../core/src/domains/access-applications/settings-catalog";
import { Popconfirm } from "../interactive-ui";
import { FilePlus2, Trash2 } from "lucide-react";
import { Alert, Space, Typography } from "../display-ui";
import { DeadlineDetails, deadlineExamples } from "./deadline-details";
import { WorkScheduleDetails } from "./work-schedule-details";
import { CardDrawer } from "./card-drawer";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { usePageRefresh } from "../lib/use-page-refresh";
import { useEffect, useState } from "react";
import { Form, Input, InputNumber, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { RowActionButton } from "../components/row-action-button";
import { apiFetch } from "../lib/api";
import { formatDateTime } from "../lib/format-date";
export interface Rule {
  contract?: {version:number;start:string;calendar_pause:string;business_pause:string;finish:string;effect:string};
  contract_legacy?:boolean;
  id: string;
  key: string;
  version: number;
  kind: string;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  reason: string | null;
  legal_source: string | null;
  legal_revision: string | null;
  legal_limits: {min_hours?:number;max_hours?:number;clock?:string} | null;
  params: {
    hours: number;
    clock: string;
    start?: number;
    end?: number;
    timezone?: string;
    days?: number[];
    advance_minutes?: number;
  };
}
const names: Record<string, string> = {
  gate_response: "Реакция охраны на открытие шлагбаума",
  emergency_primary: "Принятие аварийного сигнала основным дежурным",
  emergency_reserve: "Принятие аварийного сигнала резервным дежурным",
  incident_update_escalation: "Уведомление председателя о просроченном обновлении по аварии",
  [APPLICATION_PROCESSING_RULES.entrance_pass]: "Постоянный доступ в подъезд — срок обработки",
  [APPLICATION_PROCESSING_RULES.permanent_vehicle]: "Постоянный доступ в ЖК — срок обработки",
  [APPLICATION_PROCESSING_RULES.parking_access]: "Постоянный доступ на паркинг — срок обработки",
  [APPLICATION_PROCESSING_RULES.cleaning]: "Клининг — срок обработки",
  financial_monthly_publication: "Размещение месячного финансового отчёта",
  financial_annual_publication: "Размещение годового финансового отчёта",
  task_accept: "Ожидание принятия задания",
  task_escalation: "Повторная эскалация назначения",
  work_schedule: "Рабочий график",
  first_response: "Первый ответ",
  author_reminder: "Напоминание автору",
  request_admin_close_wait: "Проверка при отсутствии ответа автора",
  request_reopen: "Окно повторного открытия",
  digest_time: "Сводка — в конце смены",
  invite_expiry: "Срок приглашения",
  tenant_wait: "Ожидание собственника",
  registration_stage: "Этап рассмотрения",
  dispute_total: "Общий срок спора",
};
const isProcessingRule = (key?: string) => key != null && Object.values<string>(APPLICATION_PROCESSING_RULES).includes(key);
const reactionMinutes = (hours: number) => Math.round(hours * 6000) / 100;
const durationNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
function durationWithClock(params: Rule["params"]) {
  const seconds = Math.round(params.hours * 3600);
  if (seconds < 3600) {
    const duration = seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} сек`;
    const clock = params.clock === "working" ? "рабочего" : "календарного";
    return `${duration} ${clock} времени`;
  }
  return `${durationNumber.format(params.hours)} ${params.clock === "working" ? "рабочих" : "календарных"} ч`;
}
const ruleDetails=(rule:Rule)=>{
 if(!rule.version)return "Не настроен — назначение недоступно";
 const p=typeof rule.params==="string" ? JSON.parse(rule.params) as Rule["params"] : rule.params;
 if (rule.key === "gate_response") {
   const start = !p.advance_minutes ? "время приезда" : `за ${p.advance_minutes} мин до приезда`;
   return `${reactionMinutes(p.hours)} мин; для предварительной заявки — ${start}`;
 }
 return `${durationWithClock(p)}${p.clock==="working" ? `; график ${p.start ?? 8}:00–${p.end ?? 20}:00, ${p.timezone ?? "Asia/Almaty"}; дни: ${(p.days ?? [0,1,2,3,4,5,6]).map(d=>["Вс","Пн","Вт","Ср","Чт","Пт","Сб"][d]).join(", ")}` : ""}`;
};
export function TimeRulesPage({ onDelete }: { onDelete?: (key: string) => void } = {}) {
  const [rules, setRules] = useState<Rule[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<Rule | null>(null);
  const [selected, setSelected] = useState<Rule | null>(null);
  const [returnRule, setReturnRule] = useState<{rule: Rule; values: object} | null>(null);
  const [history, setHistory] = useState<Rule[]>([]);
  const [form] = Form.useForm();
  const load = async () => {
    setBusy(true);
    try {
      const result = await apiFetch<{ items: Rule[] }>(
        "/v1/registry/time-rules",
      );
      setHistory(result.items);
      setRules(
        result.items
          .map((r) => ({
            ...r,
            params:
              typeof r.params === "string" ? JSON.parse(r.params) : r.params ?? {clock:"working"},
          }))
          .filter((r, i, a) => a.findIndex((x) => x.key === r.key) === i),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };
  usePageRefresh(load, !busy);
  useEffect(() => {
    void load();
  }, []);
  const save = async () => {
    try {
      const values = await form.validateFields();
      setBusy(true);
      const { reason, ...fields } = values;
      const params = editing?.key === "gate_response"
        ? {
          hours: Number(fields.reaction_minutes) / 60,
          clock: "calendar",
          ...(fields.advance_minutes == null ? {} : { advance_minutes: fields.advance_minutes }),
        }
        : isProcessingRule(editing?.key) ? { hours: fields.hours, clock: "calendar" } : fields;
      await apiFetch(`/v1/registry/time-rules/${editing!.key}`, {
        method: "POST",
        body: { params, reason },
      });
      if (returnRule) { form.resetFields(); form.setFieldsValue(returnRule.values); setEditing(returnRule.rule); setReturnRule(null); }
      else setEditing(null);
      await load();
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const editRule = (r: Rule) => {
    form.resetFields();
    if (r.key === "gate_response") form.setFieldsValue({
      reaction_minutes: r.version ? reactionMinutes(r.params.hours) : undefined,
      advance_minutes: r.params.advance_minutes,
    });
    else form.setFieldsValue({...r.params, timezone: r.params.timezone ?? "Asia/Almaty", days: r.params.days ?? [0,1,2,3,4,5,6]});
    setEditing(r);
  };
  const deleteControl = (rule: Rule, compact = false) => {
    if (!onDelete) return null;
    const label = `Удалить регламент «${names[rule.key] ?? rule.key}»`;
    return <Popconfirm title={label + "?"} okText="Удалить" cancelText="Отмена" okButtonProps={{ danger: true }}
      onConfirm={() => { onDelete(rule.key); setSelected(null); void load(); }}>
      <Button danger size={compact ? "icon" : undefined} aria-label={compact ? label : undefined}
        title={compact ? label : undefined} icon={<Trash2 size={16} aria-hidden />}>
        {compact ? null : "Удалить регламент"}
      </Button>
    </Popconfirm>;
  };
  const duration = (r: Rule) => !r.version ? "Не настроен" : r.key === "gate_response" ? `${reactionMinutes(r.params.hours)} мин` : r.key === "digest_time" ? "Окончание текущей смены" : r.key === "work_schedule" ? `${r.params.start}:00–${r.params.end}:00 (${r.params.timezone})` : durationWithClock(r.params);
  const renderDetails = (r: Rule) => <Space direction="vertical">
          {r.contract && <Typography.Paragraph>Начало: {r.contract.start}<br/>Отсчёт: {r.contract.calendar_pause}<br/>{r.contract.business_pause}<br/>Погашение: {r.contract.finish}<br/>По истечении: {r.contract.effect}<br/>Условия, версия {r.contract.version}{r.contract_legacy ? " (исходные условия старой версии)" : ""}</Typography.Paragraph>}
          {r.kind==="legal" && <Alert type="warning" message={`Правовой регламент: ${r.legal_source ?? "источник не заполнен"}; редакция: ${r.legal_revision ?? "не заполнена"}`} description={`Допустимая длительность: ${r.legal_limits?.min_hours ?? "не задана"}–${r.legal_limits?.max_hours ?? "не задана"} ч`} />}
          {history.filter(v=>v.key===r.key && v.version).map(v=><Typography.Paragraph key={v.id}>Версия {v.version} · {formatDateTime(v.created_at)} · автор: {v.created_by_name ?? (v.created_by ? "Сотрудник" : "Начальная настройка")}<br/>{v.reason}<br/>{ruleDetails(v)}{v.contract && <><br/>Условия, версия {v.contract.version}: {v.contract.effect}{v.contract_legacy ? " (исходные)" : ""}</>}</Typography.Paragraph>)}
        </Space>;
  return (
    <PageLayout title="Регламенты">

      {error && <Alert type="error" message={error} showIcon />}
      <ConfigurableTable storageKey="columns.time-rules" onMobileRowClick={r => setSelected(r)} settingsPlacement="page"
        rowKey="key"
        dataSource={rules}
        mobileRender={r => <div className="mobile-summary">
          <Button type="link" onClick={() => setSelected(r)}>{names[r.key] ?? r.key}</Button>
          <Typography.Text>{duration(r)}</Typography.Text>
          {r.version ? <Typography.Text type="secondary">Версия {r.version}</Typography.Text> : null}
          <Space>
            {r.key !== "digest_time" && <Button icon={<FilePlus2 size={16} aria-hidden />} onClick={() => editRule(r)}>Новая версия</Button>}
            {deleteControl(r, true)}
          </Space>
        </div>}
        loading={busy}
        scroll={{ x: 900 }}
        columns={[
          {
            title: "Правило",
            dataIndex: "key",
            render: (v, r) => <Button type="link" onClick={() => setSelected(r)}>{names[String(v)] ?? String(v)}</Button>,
          },
          { title: "Версия", dataIndex: "version" },
          {
            title: "Длительность",
            render: (_, r) => duration(r),
          },
          {
            title: "Действие",
            rowActions: true,
            render: (_, r) => (
              <Space><RowActionButton label="Новая версия" icon={FilePlus2} disabled={r.key === "digest_time"} onClick={() => editRule(r)} />
                {deleteControl(r, true)}
              </Space>
            ),
          },
        ]}
      />
      <CardDrawer open={!!selected} title={selected ? names[selected.key] ?? selected.key : "Регламент"} onClose={() => setSelected(null)}
        footer={selected && <Space wrap>
          {deleteControl(selected)}
          {selected.key !== "digest_time" && <Button icon={<FilePlus2 size={16} aria-hidden />} onClick={() => {
            setSelected(null);
            editRule(selected);
          }}>Новая версия</Button>}
        </Space>}>
        {selected?.key === "work_schedule"
          ? <WorkScheduleDetails rule={selected} versions={history.filter(v => v.key === selected.key && v.version)} />
          : selected?.version && Object.hasOwn(deadlineExamples, selected.key)
            ? <DeadlineDetails rule={selected} duration={duration(selected)} history={history.filter(v => v.key === selected.key && v.version)} describe={ruleDetails} />
            : selected && renderDetails(selected)}
      </CardDrawer>
      <CardDrawer
        title={editing ? names[editing.key] ?? editing.key : "Регламент"}
        open={!!editing}
        onClose={() => { if (returnRule) { form.resetFields(); form.setFieldsValue(returnRule.values); setEditing(returnRule.rule); setReturnRule(null); } else setEditing(null); }}
        closeDisabled={busy}
        footer={close => <Space wrap>
          <Button disabled={busy} onClick={close}>Отмена</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>Сохранить версию</Button>
        </Space>}
      >
        <Form name="registration-time-rule" form={form} layout="vertical">
          {editing?.key !== "work_schedule" && editing?.key !== "gate_response" && !isProcessingRule(editing?.key) && <Alert type="info" showIcon
            message="Часы, рабочие дни и часовой пояс общие для всех правил с рабочим отсчётом времени."
            description={<Button type="link" disabled={!rules.some(r => r.key === "work_schedule") || busy} onClick={() => {
              const schedule = rules.find(r => r.key === "work_schedule");
              if (!schedule || !editing) return;
              setReturnRule({rule: editing, values: form.getFieldsValue(true)});
              form.resetFields(); form.setFieldsValue(schedule.params); setEditing(schedule);
            }}>Открыть общий график</Button>} style={{marginBottom: 16}} />}
          {editing?.key === "work_schedule" && <Alert type="info" showIcon message="Изменения общего графика применяются к новым срокам всех правил с рабочим отсчётом. Уже запущенные таймеры сохраняют прежний график." style={{marginBottom: 16}} />}

          {editing?.key === "gate_response" ? <>
            <Form.Item name="reaction_minutes" label="Срок реакции, минут"
              rules={[{ required: true, type: "number", min: 0.01, max: 527040 }]}>
              <InputNumber min={0.01} max={527040} precision={2} />
            </Form.Item>
            <Form.Item name="advance_minutes" label="Начать отсчёт за, минут до приезда"
              rules={[{ type: "integer", min: 0 }]}>
              <InputNumber min={0} precision={0} />
            </Form.Item>
            <Typography.Paragraph>Для предварительных заявок оставьте поле пустым, чтобы начать отсчёт со времени ожидаемого приезда.</Typography.Paragraph>
          </> : <>
          <Form.Item
            name="hours"
            hidden={editing?.key==="work_schedule"}
            label={isProcessingRule(editing?.key) ? "Срок обработки, календарных часов" : "Длительность, часов"}
            rules={[{ required: true }]}
          >
            <InputNumber disabled={editing?.key==="work_schedule"} min={0.5} max={8784} />
          </Form.Item>
          <Form.Item
            name="clock"
            hidden={editing?.key==="work_schedule" || isProcessingRule(editing?.key)}
            label="Отсчёт времени"
            rules={[{ required: true }]}
          >
            <Select disabled={editing?.key==="work_schedule"}
              options={[
                { value: "calendar", label: "Календарное" },
                { value: "working", label: "Рабочее" },
              ]}
            />
          </Form.Item>
          </>}
          <Form.Item hidden={editing?.key!=="work_schedule"} name="start" label="Открытие, час">
            <InputNumber disabled={editing?.key!=="work_schedule"} min={0} max={23} precision={0} />
          </Form.Item>
          <Form.Item hidden={editing?.key!=="work_schedule"} name="end" label="Окончание, час">
            <InputNumber disabled={editing?.key!=="work_schedule"} min={1} max={24} precision={0} />
          </Form.Item>
          <Form.Item hidden={editing?.key!=="work_schedule"} name="timezone" label="Часовой пояс">
            <Input disabled={editing?.key!=="work_schedule"} />
          </Form.Item>
          <Form.Item hidden={editing?.key!=="work_schedule"} name="days" label="Рабочие дни">
            <Select
              disabled={editing?.key!=="work_schedule"}
              mode="multiple"
              options={["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"].map(
                (label, value) => ({ label, value }),
              )}
            />
          </Form.Item>
          <Form.Item
            name="reason"
            label="Причина изменения"
            rules={[{ required: true }]}
          >
            <Input.TextArea maxLength={300} />
          </Form.Item>
        </Form>
      </CardDrawer>
    </PageLayout>
  );
}
