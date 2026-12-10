import { useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { Button } from "../components/cabinet-button";
import { PageLayout } from "../components/page-layout";
import { Alert, Space, Tag, Typography } from "../display-ui";
import { CalendarInput, Form, Input, Select } from "../forms-ui";
import { apiFetch, type ApiRequest } from "../lib/api";
import { formatDateTime } from "../lib/format-date";
import { CardDrawer } from "./card-drawer";

dayjs.extend(utc);
dayjs.extend(timezone);

interface Barrier { id: string; name: string; location: string; active: boolean }
interface Shift {
  id: string; barrier_id: string; is_test: boolean; starts_at: string; ends_at: string;
  primary_person_id: string; reserve_person_id: string;
}
interface GateSettings {
  barriers: Barrier[];
  shifts: Shift[];
  staff: { id: string; full_name: string; is_test: boolean }[];
  applications?: { kind: string; is_test: boolean; person_id: string }[];
}
const url = "/v1/access-applications/barriers";
const required = [{ required: true, message: "Заполните это поле" }];
const passKinds = [
  { value: "permanent_vehicle", label: "Постоянный проезд" },
  { value: "parking_access", label: "Доступ на паркинг" },
  { value: "entrance_pass", label: "Пропуск в подъезд" },
];

export function GateSettingsPage() {
  const [data, setData] = useState<GateSettings>();
  const [dialog, setDialog] = useState<"barrier" | Barrier>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [testMode, setTestMode] = useState(false);
  const [passMode, setPassMode] = useState("live");
  const [pass, setPass] = useState(passKinds[0]!.value);
  const [assignee, setAssignee] = useState("");
  const [form] = Form.useForm();
  const requestKey = useRef("");
  const inFlight = useRef(false);
  const reload = async () => setData(await apiFetch<GateSettings>(url));
  useEffect(() => { void reload().catch(e => setError(e instanceof Error ? e.message : "Ошибка загрузки")); }, []);

  function open(target: "barrier" | Barrier) {
    setDialogError("");
    requestKey.current = crypto.randomUUID();
    form.resetFields();
    setTestMode(false);
    setDialog(target);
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
    const options = { method: "POST" as const, idempotencyKey: requestKey.current };
    if (dialog === "barrier") {
      await change(url, { ...options, body: { name: fields.name, location: fields.location } }, true);
      return;
    }
    const startsAt = dayjs.tz(String(fields.starts_at), "Asia/Almaty");
    const endsAt = dayjs.tz(String(fields.ends_at), "Asia/Almaty");
    if (!startsAt.isValid() || !endsAt.isAfter(startsAt)) {
      setDialogError("Конец смены должен быть позже её начала");
      return;
    }
    await change(`${url}/${dialog.id}/shifts`, { ...options, body: {
      starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), is_test: testMode,
      primary_person_id: fields.primary_person_id, reserve_person_id: fields.reserve_person_id,
    } }, true);
  }

  const staff = data?.staff ?? [];
  const options = staff.filter(person => person.is_test === testMode)
    .map(person => ({ value: person.id, label: person.full_name }));
  const staffName = (id: string) => staff.find(person => person.id === id)?.full_name ?? "Сотрудник недоступен";
  return (
    <PageLayout title="Ограждения" actions={<Button type="primary" disabled={busy} onClick={() => open("barrier")}>Добавить шлагбаум</Button>}>
      {error && <Alert type="error" message={error} />}
      {!data && !error && <Typography.Text>Загрузка…</Typography.Text>}
      {data?.barriers.length === 0 && <Typography.Text>Шлагбаумы ещё не настроены</Typography.Text>}
      {data?.barriers.map(barrier => (
        <section key={barrier.id} className="cabinet-detail-section">
          <Typography.Title level={3}>{barrier.name}</Typography.Title>
          <Typography.Paragraph>{barrier.location} <Tag>{barrier.active ? "Включён" : "Выключен"}</Tag></Typography.Paragraph>
          <Space wrap>
            <Button disabled={busy} onClick={() => open(barrier)}>Добавить смену</Button>
            <Button disabled={busy} aria-label={`${barrier.active ? "Выключить" : "Включить"} ${barrier.name}`}
              onClick={() => void change(`${url}/${barrier.id}`, { method: "PATCH", body: { active: !barrier.active } })}>
              {barrier.active ? "Выключить" : "Включить"}
            </Button>
          </Space>
          {data.shifts.filter(shift => shift.barrier_id === barrier.id).map(shift => (
            <dl key={shift.id}>
              <dt>{formatDateTime(shift.starts_at)}–{formatDateTime(shift.ends_at)} {shift.is_test && <Tag>Тест</Tag>}</dt>
              <dd>Дежурный — <span>{staffName(shift.primary_person_id)}</span></dd>
              <dd>Резервный — <span>{staffName(shift.reserve_person_id)}</span></dd>
            </dl>
          ))}
        </section>
      ))}
      {data && <section className="cabinet-detail-section" aria-label="Исполнители заявок на пропуска">
        <Typography.Title level={3}>Исполнители заявок на пропуска</Typography.Title>
        <Space wrap>
          <Select aria-label="Вид заявки" value={pass} options={passKinds}
            onChange={value => { setPass(value); setAssignee(""); }} />
          <Select aria-label="Режим" value={passMode} options={[
            { value: "live", label: "Рабочий" }, { value: "test", label: "Тестовый" },
          ]} onChange={value => { setPassMode(value); setAssignee(""); }} />
          <Select aria-label="Исполнитель" value={assignee || data.applications?.find(item => item.kind === pass &&
            item.is_test === (passMode === "test"))?.person_id}
            options={staff.filter(item => item.is_test === (passMode === "test"))
              .map(item => ({ value: item.id, label: item.full_name }))}
            onChange={setAssignee} />
          <Button type="primary" disabled={!assignee || busy} onClick={() => void change("/v1/access-applications/assignment", {
            method: "PUT", body: { kind: pass, is_test: passMode === "test", person_id: assignee },
          })}>Сохранить исполнителя</Button>
        </Space>
      </section>}
      <CardDrawer open={!!dialog} title={dialog === "barrier" ? "Новый шлагбаум" : "Новая смена по времени Алматы"}
        onClose={() => setDialog(undefined)} closeDisabled={busy}
        footer={close => <Space wrap>
          <Button disabled={busy} onClick={close}>Отмена</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>Сохранить</Button>
        </Space>}>
        {dialogError && <Alert type="error" message={dialogError} />}
        <Form form={form} layout="vertical">
          {dialog === "barrier" ? <>
            <Form.Item name="name" label="Название" rules={required}><Input maxLength={300} /></Form.Item>
            <Form.Item name="location" label="Местоположение" rules={required}><Input maxLength={300} /></Form.Item>
          </> : <>
            <Select aria-label="Режим смены" value={testMode ? "test" : "live"} options={[
              { value: "live", label: "Рабочая смена" }, { value: "test", label: "Тестовая смена" },
            ]} onChange={value => {
              setTestMode(value === "test");
              form.resetFields(["primary_person_id", "reserve_person_id"]);
            }} />
            <Form.Item name="starts_at" label="Начало смены" rules={required}><CalendarInput showTime /></Form.Item>
            <Form.Item name="ends_at" label="Конец смены" rules={required}><CalendarInput showTime /></Form.Item>
            <Form.Item name="primary_person_id" label="Дежурный" rules={required}><Select options={options} /></Form.Item>
            <Form.Item name="reserve_person_id" label="Резервный сотрудник" rules={required}><Select options={options} /></Form.Item>
          </>}
        </Form>
      </CardDrawer>
    </PageLayout>
  );
}
