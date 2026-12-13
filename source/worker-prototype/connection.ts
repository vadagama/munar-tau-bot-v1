import type { Report, Task, Workspace } from "./model";
import type { Action } from "./task-forms";

export type WorkAction = Action | "accept" | "start";

export interface WorkerConnection {
  readonly fullName: string;
  load(): Promise<Workspace>;
  task(id: string): Promise<Task>;
  saveDraft(id: string, draft: Report | undefined): Promise<void>;
  markRead(workspace: Workspace): void;
  act(task: Task, action: WorkAction, values: Record<string, string>, files?: File[]): Promise<void>;
  submit(task: Task, report: Report): Promise<void>;
}
