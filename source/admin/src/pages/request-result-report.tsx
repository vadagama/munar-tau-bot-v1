import { Form, Select, type FormInstance } from "../forms-ui";
import type { RelatedTask } from "./open-tasks-notice";
import { SavedFileGallery } from "./publication-report-files";

export function RequestResultReport({ tasks, form, onError }: {
  tasks: RelatedTask[];
  form: FormInstance;
  onError: (message: string) => void;
}) {
  const reportId = Form.useWatch("selected_task_report_id", form);
  const reports = tasks.flatMap(task => {
    const report = task.state === "accepted_admin" ? task.reports?.at(-1) : undefined;
    return report?.id ? [{ ...report, id: report.id, taskNumber: task.number }] : [];
  });
  const selected = reports.find(report => report.id === reportId);
  const photos = selected?.attachments?.filter(file => file.mime.startsWith("image/")) ?? [];

  if (!tasks.length) return null;
  return <>
    <Form.Item name="selected_task_report_id" label="Отчёт по заданию" rules={[{
      validator: (_, value) => !value || reports.some(report => report.id === value)
        ? Promise.resolve()
        : Promise.reject(new Error("Выберите действующий принятый отчёт")),
    }]}>
      <Select allowClear disabled={!reports.length}
        placeholder={reports.length ? "Выберите отчёт (необязательно)" : "Нет принятых отчётов"}
        options={reports.map(report => ({ value: report.id, label: `${report.taskNumber} · отчёт версии ${report.version}` }))} />
    </Form.Item>
    {selected && (photos.length ? <SavedFileGallery
      files={photos} label="Фотографии выбранного отчёта"
      filePath={file => `/v1/files/${encodeURIComponent(file.id)}/url`}
      onError={() => onError("Не удалось открыть фотографию отчёта")}
    /> : <p className="text-sm text-muted-foreground">В выбранном отчёте нет фотографий.</p>)}
  </>;
}
