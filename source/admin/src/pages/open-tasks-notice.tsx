import { useEffect, useState } from "react";
import { Alert, Typography } from "../display-ui";
import { apiFetch } from "@munar/client/api";
import { taskInstruction } from "./task-instruction";
import type { SavedFile } from "./publication-report-files";

type TaskDetails = NonNullable<Parameters<typeof taskInstruction>[0]>;
export type RelatedTask = TaskDetails & {
  id: string;
  number: string;
  state: string;
  due_at?: string;
  assignee_name?: string | null;
  reports?: (Record<string, unknown> & { id?: string; version: number; attachments?: SavedFile[] })[];
};

export function OpenTasksNotice({ tasks, requestId }: { tasks: RelatedTask[]; requestId: string }) {
  const [legacyDetails, setLegacyDetails] = useState<Record<string, TaskDetails>>({});
  useEffect(() => {
    // Старые версии API возвращают только номер, состояние и срок.
    const missing = tasks.filter(task => task.instruction === undefined);
    if (!missing.length) return;
    let active = true;
    void Promise.allSettled(missing.map(async task => [
      task.id,
      await apiFetch<TaskDetails>(`/v1/tasks/${encodeURIComponent(task.id)}`),
    ] as const)).then(results => {
      if (active) setLegacyDetails(Object.fromEntries(results.flatMap(result => result.status === "fulfilled" ? [result.value] : [])));
    });
    return () => { active = false; };
  }, [tasks]);

  return <Alert type="warning" showIcon message="Незакрытые связанные задания" description={<>
    <ul className="my-2 list-disc space-y-1 ps-5">
      {tasks.map(task => {
        const details = task.instruction === undefined ? legacyDetails[task.id] ?? task : task;
        const { description } = taskInstruction({ ...details, request_id: requestId });
        const text = description && description.toLowerCase() !== "нужно выполнить" ? description : details.title;
        return <li key={task.id}>
          <Typography.Link href={`/tasks?task=${encodeURIComponent(task.id)}`} target="_blank" rel="noopener noreferrer">
            {text ? `${task.number} — ${text}` : task.number}
          </Typography.Link>
        </li>;
      })}
    </ul>
    <p>При отправке итогового ответа эти задания будут автоматически отменены.</p>
  </>} />;
}
