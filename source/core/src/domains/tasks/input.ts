import { requireTaskAssignee } from "./assignees.ts";
import type { DbExecutor } from "../../db/client.ts";
import { invalid, type Row } from "../registry/validation.ts";
import { content } from "../../validation.ts";
import type { TaskRow } from "./access.ts";
import type { EvidenceRequirement } from "./report.ts";

export function evidenceInput(value: unknown): EvidenceRequirement[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 30) {
    invalid("Некорректный чек-лист");
  }
  const result = value.map((item: unknown) => {
    if (!item || typeof item !== "object") {
      invalid("Некорректный пункт чек-листа");
    }
    const r = item as Row;
    if (typeof r.required !== "boolean") {
      invalid("Укажите обязательность доказательства");
    }
    if (r.kind !== undefined && r.kind !== "photo" && r.kind !== "file") {
      invalid("Неизвестный вид доказательства");
    }
    return {
      id: content(r.id),
      required: r.required,
      ...(r.kind === "photo" ? { kind: "photo" as const } : {}),
    };
  });
  if (new Set(result.map((r) => r.id)).size !== result.length) {
    invalid("Пункты чек-листа повторяются");
  }
  return result;
}
export async function validateAssignee(exec: DbExecutor, row: TaskRow, id: string) {
  if (!row.request_id && !row.building_ids.length) invalid("Укажите область задания");
  await requireTaskAssignee(exec, id, row.is_test);
}
