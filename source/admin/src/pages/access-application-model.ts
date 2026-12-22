import { applicationKindLabel, applicationStateLabel } from "../../../core/src/domains/access-applications/settings-catalog";

export const accessApplicationsPath = "/access-applications";
export const accessApplicationsApi = "/v1/access-applications";

export interface Application {
  id: string;
  number: string;
  kind: string;
  state: string;
  variant_name?: string | null;
  submitted_at?: string | null;
  assignee_name?: string | null;
  reaction_due_at?: string | null;
}

export const applicationKind = (row: Pick<Application, "variant_name" | "kind">) => row.variant_name ?? applicationKindLabel(row.kind);
export const applicationState = applicationStateLabel;

export function applicationAssignee(row: Application) {
  return row.assignee_name === null ? "Не назначен" : row.assignee_name;
}
