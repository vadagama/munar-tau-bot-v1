import { Alert, Space } from "../display-ui";
import { isVersionConflict, VERSION_CONFLICT_MESSAGE } from "./version-conflict";
import { useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { CalendarInput, Form, Input } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { apiFetch } from "@munar/client/api";
import { TASK_ACTION_ICONS } from "./task-action-icons";
import { AddReportFiles, FileGrid, PendingFileTile, ReportPhotoPreview, SavedFileTile } from "./publication-report-files";
import type { EvidenceRequirement } from "../../../core/src/domains/tasks/report";
type Row = Record<string, unknown>;
type PendingFile = { id: string; filename: string; size_bytes: number; status: string; mime: string };
type DraftFile = PendingFile & { attachmentId?: string; localFile?: File };
const required = [{ required: true, message: "Заполните поле" }];

function isPhoto(file: { mime?: string; filename: string }) {
  return file.mime ? file.mime.startsWith("image/") : /\.(avif|gif|heic|heif|jpe?g|png|webp)$/i.test(file.filename);
}

function assignEvidence(requirements: EvidenceRequirement[], files: DraftFile[]) {
  const available = files.filter(file => file.status === "complete" || file.localFile);
  const checklist = requirements.map(requirement => ({ requirement, attachmentIds: [] as string[] }));
  // Сначала обязательные пункты. Фото распределяются раньше файлов любого типа.
  const priority = [...checklist].sort((a, b) =>
    Number(b.requirement.required) - Number(a.requirement.required) ||
    Number(b.requirement.kind === "photo") - Number(a.requirement.kind === "photo"));
  for (const item of priority) {
    const photo = item.requirement.kind === "photo";
    const preferred = available.findIndex(file => isPhoto(file) === photo);
    const index = preferred === -1 && !photo && available.length > 0 ? 0 : preferred;
    if (index >= 0) item.attachmentIds.push(available.splice(index, 1)[0]!.id);
  }
  for (const file of available) {
    const item = priority.find(({ requirement }) => requirement.kind !== "photo" || isPhoto(file));
    item?.attachmentIds.push(file.id);
  }
  return checklist;
}

export function TaskReportForm(
  { task, onSaved, onBusyChange, onDirtyChange, onConflict, onFilesChange }: {
    task: Row;
    onSaved: () => Promise<void>;
    onBusyChange?: (busy: boolean) => void;
    onDirtyChange?: (dirty: boolean) => void;
    onConflict?: () => Promise<void>;
    onFilesChange: (files: PendingFile[]) => void;
  },
) {
  const [initialPerformedAt] = useState(() => dayjs().format("YYYY-MM-DDTHH:mm"));
  const [files, setFiles] = useState<DraftFile[]>(
    () => ((task.pending_files as PendingFile[]) ?? []).map(file => ({ ...file, attachmentId: file.id })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [explainMissing, setExplainMissing] = useState(false);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const key = useRef(crypto.randomUUID());
  const [preview, setPreview] = useState<File | { title: string; url: string }>();
  const requirements = (task.required_evidence as EvidenceRequirement[]) ?? [];
  const evidence = assignEvidence(requirements, files);
  const missing = evidence.filter(item => item.requirement.required && !item.attachmentIds.length);
  const needsReselection = files.some(file => file.status !== "complete" && !file.localFile);

  function syncDraft(next: DraftFile[]) {
    setFiles(next);
    onFilesChange(next.flatMap(({ attachmentId, filename, size_bytes, status, mime }) =>
      attachmentId ? [{ id: attachmentId, filename, size_bytes, status, mime }] : []));
  }

  function addFiles(selected: File[]) {
    if (busy || selected.length === 0) return;
    setError(null);
    onDirtyChange?.(true);
    key.current = crypto.randomUUID();
    const draft = [...files];
    for (const file of selected) {
      const index = draft.findIndex(item => item.status !== "complete" && !item.localFile &&
        item.filename === file.name && item.size_bytes === file.size && (!file.type || file.type === item.mime));
      if (index >= 0) {
        draft[index] = { ...draft[index]!, localFile: file };
      } else {
        draft.push({
          id: crypto.randomUUID(),
          filename: file.name,
          size_bytes: file.size,
          mime: file.type,
          status: "incomplete",
          localFile: file,
        });
      }
    }
    setFiles(draft);
  }

  async function uploadFiles() {
    const draft = [...files];
    for (const [index, item] of draft.entries()) {
      if (item.status === "complete" || !item.localFile) continue;
      const file = item.localFile;
      let attachmentId = item.attachmentId;
      try {
        if (attachmentId) {
          try {
            await apiFetch(`/v1/files/${attachmentId}/complete`, { method: "POST" });
            draft[index] = { ...item, status: "complete" };
            syncDraft([...draft]);
            continue;
          } catch {
            await apiFetch(`/v1/files/${attachmentId}/retry`, { method: "POST" });
          }
        } else {
          const result = await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
            method: "POST",
            body: { owner_type: "task", owner_id: task.id, filename: file.name, size: file.size, mime: file.type },
          });
          attachmentId = result.attachment_id;
          draft[index] = { ...item, attachmentId };
          syncDraft([...draft]);
        }
        await apiFetch(`/v1/files/${attachmentId}/upload`, { method: "POST", file });
        await apiFetch(`/v1/files/${attachmentId}/complete`, { method: "POST" });
        draft[index] = { ...item, attachmentId, status: "complete" };
        syncDraft([...draft]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Загрузка не завершена";
        throw new Error(`«${file.name}» — ${message}`);
      }
    }
    return new Map(draft.map(file => [file.id, file.attachmentId!]));
  }

  async function remove(file: DraftFile) {
    if (busy) return;
    setError(null);
    const remaining = files.filter(item => item.id !== file.id);
    if (!file.attachmentId) {
      setFiles(remaining);
      key.current = crypto.randomUUID();
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/v1/tasks/${task.id}/report-files/${file.attachmentId}`, { method: "DELETE" });
      syncDraft(remaining);
      key.current = crypto.randomUUID();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось убрать файл");
    } finally {
      setBusy(false);
    }
  }

  async function submit(values: Row) {
    if (busy || needsReselection) return;
    if (missing.length > 0 && !explainMissing) {
      setExplainMissing(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadFiles();
      const assigned = new Set(evidence.flatMap(item => item.attachmentIds));
      const additional = [...uploaded].filter(([id]) => !assigned.has(id)).map(([, attachmentId]) => attachmentId);
      await apiFetch(
        `/v1/tasks/${task.id}/reports`,
        {
          method: "POST",
          idempotencyKey: key.current,
          body: {
            version: task.version,
            performed_work: values.result,
            result: values.result,
            limitations: "",
            performed_at: new Date(String(values.performed_at)).toISOString(),
            ...(additional.length > 0 ? { additional_attachment_ids: additional } : {}),
            evidence: evidence.map(({ requirement, attachmentIds }) => ({
              requirement_id: requirement.id,
              attachment_ids: attachmentIds.map(id => uploaded.get(id)!),
              ...(requirement.required && !attachmentIds.length
                ? { missing_reason: values.missing_reason }
                : {}),
            })),
          },
        },
      );
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить отчёт");
      if (isVersionConflict(e) && onConflict) {
        try { await onConflict(); setError(VERSION_CONFLICT_MESSAGE); }
        catch (refreshError) { setError(refreshError instanceof Error ? refreshError.message : "Не удалось обновить карточку"); }
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      {error && <Alert role="alert" type="error" message={<span className="whitespace-pre-line">{error}</span>} />}
      <Form
        layout="vertical"
        initialValues={{ performed_at: initialPerformedAt }}
        onFinish={(v) => void submit(v)}
        onValuesChange={() => {
          onDirtyChange?.(true);
          key.current = crypto.randomUUID();
        }}
        disabled={busy}
      >
        <Form.Item
          name="performed_at"
          label="Время выполнения (местное)"
          rules={required}
        >
          <CalendarInput showTime />
        </Form.Item>
        <Form.Item name="result" label="Результат" rules={required}>
          <Input.TextArea />
        </Form.Item>
        <div className="mb-4">
          <AddReportFiles disabled={busy} icon={TASK_ACTION_ICONS.upload} onAdd={addFiles} />
          {needsReselection && <p className="mt-2 text-sm text-muted-foreground">
            Повторно выберите файлы, которые не загрузились, или уберите их перед отправкой отчёта.
          </p>}
          {files.length > 0 && <FileGrid label="Файлы отчёта">
            {files.map(file => {
              const status = file.status === "complete" ? "Сохранён"
                : file.attachmentId ? "Не загружен" : undefined;
              const onRemove = () => void remove(file);
              return file.localFile
                ? <PendingFileTile key={file.id} item={{ key: file.id, file: file.localFile }} disabled={busy}
                    status={status} onPreview={() => setPreview(file.localFile)} onRemove={onRemove} />
                : <SavedFileTile key={file.id} file={file} disabled={busy} status={status} onRemove={onRemove}
                    path={file.status === "complete" ? `/v1/files/${file.attachmentId}/url` : undefined}
                    onPreview={url => setPreview({ title: file.filename, url })}
                    onError={() => setError(`Не удалось открыть файл «${file.filename}»`)} />;
            })}
          </FileGrid>}
        </div>
        {explainMissing && missing.length > 0 && (
          <Form.Item
            name="missing_reason"
            label={`Причина отсутствия доказательств (${missing.map(item => item.requirement.id).join(", ")})`}
            rules={required}
          >
            <Input.TextArea autoFocus />
          </Form.Item>
        )}
        <Button style={{ position: "sticky", bottom: 0, zIndex: 1, marginBlock: token.marginSM }} type="primary" htmlType="submit" icon={TASK_ACTION_ICONS.report} loading={busy} disabled={needsReselection}>
          Отправить отчёт
        </Button>
      </Form>
      <ReportPhotoPreview file={preview instanceof File ? preview : undefined}
        saved={preview instanceof File ? undefined : preview} onClose={() => setPreview(undefined)} />
    </Space>
  );
}
