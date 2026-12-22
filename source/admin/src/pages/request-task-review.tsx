import { useEffect, useRef, useState } from "react";
import { TASK_ACTION_TEXT } from "../../../core/src/locales/tasks";
import { Button } from "../components/cabinet-button";
import { ProcessActions } from "../components/process-card";
import { Alert } from "../display-ui";
import { Form, Input } from "../forms-ui";
import { apiFetch } from "@munar/client/api";
import { ActionPanel } from "./action-panel";
import { TASK_ACTION_ICONS } from "./task-action-icons";
import { TaskReviewFields } from "./task-review-fields";
import { isVersionConflict } from "./version-conflict";

type ReviewAction = "approve" | "cancel" | "return";
type ReviewTask = {
  state: string;
  version: number;
  can_manage: boolean;
  can_approve: boolean;
  reports: (Record<string, unknown> & { version: number })[];
};

export function RequestTaskReview({ taskId, reportVersion, onSaved }: {
  taskId: string;
  reportVersion: number;
  onSaved: () => Promise<void>;
}) {
  const [task, setTask] = useState<ReviewTask>();
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const key = useRef("");
  const [form] = Form.useForm();
  const path = `/v1/tasks/${taskId}`;

  useEffect(() => {
    let active = true;
    void apiFetch<ReviewTask>(path).then(task => {
      if (active) setTask(task);
    }).catch(() => {
      // Сам отчёт остаётся виден. Действия требуют проверки прав в карточке задания.
    });
    return () => { active = false; };
  }, [path, reportVersion]);

  const report = task?.reports?.at(-1);
  const canManage = task?.can_manage && task.state === "on_review" && report?.version === reportVersion;
  if (!canManage && !error) return null;

  async function save(values: Record<string, unknown>) {
    if (!action || !canManage || inFlight.current || !task) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`${path}/transitions`, {
        method: "POST",
        body: {
          ...values,
          action,
          version: task.version,
          ...(action !== "cancel" ? { report_version: reportVersion } : {}),
          ...(action === "return" ? {
            reason: values.expected_result,
            rework_due_at: new Date(String(values.rework_due_at)).toISOString(),
          } : {}),
        },
        idempotencyKey: key.current,
      });
      setAction(null);
      setTask(undefined);
      await onSaved();
    } catch (error) {
      if (isVersionConflict(error)) {
        setAction(null);
        setTask(undefined);
        setError("Задание изменилось. Проверьте актуальную версию отчёта.");
        await onSaved().catch(() => undefined);
      } else {
        setError(error instanceof Error ? error.message : "Не удалось сохранить решение по отчёту");
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const actions: ReviewAction[] = task?.can_approve ? ["approve", "cancel", "return"] : ["cancel", "return"];
  const title = action ? TASK_ACTION_TEXT[action] : "";
  return <>
    {!action && error && <Alert type="error" message={error} />}
    {canManage && <ProcessActions primary="approve">
      {actions.map(value => <Button key={value} icon={TASK_ACTION_ICONS[value]} onClick={() => {
        form.resetFields();
        key.current = crypto.randomUUID();
        setError(null);
        setAction(value);
      }}>{TASK_ACTION_TEXT[value]}</Button>)}
    </ProcessActions>}
    <ActionPanel title={title} open={!!action} error={error} busy={busy} form={form}
      onCancel={() => { setAction(null); setError(null); }}>
      <Form form={form} layout="vertical" onFinish={values => void save(values)}
        onValuesChange={() => { key.current = crypto.randomUUID(); }}>
        <TaskReviewFields action={action} report={report} />
        {action === "cancel" && <Form.Item name="reason" label="Причина / основание"
          rules={[{ required: true, whitespace: true, message: "Укажите причину / основание" }]}>
          <Input.TextArea />
        </Form.Item>}
        <Button htmlType="submit" type="primary" loading={busy} icon={action ? TASK_ACTION_ICONS[action] : undefined}>
          {title}
        </Button>
      </Form>
    </ActionPanel>
  </>;
}
