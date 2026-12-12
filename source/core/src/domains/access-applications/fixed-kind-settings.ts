import type { DbExecutor } from "../../db/client.ts";
import type { ApplicationKind, ApplicationKindSettings } from "./settings-catalog.ts";

export async function getApplicationKindSettings(exec: DbExecutor, kind: ApplicationKind) {
  const [settings] = await exec.query<ApplicationKindSettings>(
    "select kind,name,reaction_seconds from access_application_kind_settings where kind=$1",
    [kind],
  );
  return settings;
}

export function fixedReactionDeadline(now: Date, seconds: number) {
  return { id: null, starts: now, due: new Date(now.getTime() + seconds * 1000) };
}
