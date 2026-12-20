import { fmtDate, isUuid, type Lang } from "../../bot/text.ts";
import type { DbExecutor } from "../../db/client.ts";
import { requestStateText } from "../../locales/requests.ts";
import { taskStateText } from "../../locales/tasks.ts";
import type { Actor } from "../../pdp/types.ts";
import { messageButton } from "../../templates/message.ts";
import { t, type TemplateStore } from "../../templates/store.ts";
import { isManager, type RequestRow } from "../requests/access.ts";

export const WORKER_MINI_APP_ORIGIN = "https://osi-worker.pages.dev";
type TargetKind = "application" | "task" | "request";
type Targets = Partial<Record<TargetKind, unknown>>;

export function applicationStatusText(state: string, lang: Lang) {
  return t(
    undefined,
    lang,
    `access_application.${state === "new" ? "submitted" : state}`,
  );
}

async function cardStatus(
  exec: DbExecutor,
  actor: Actor,
  kind: TargetKind,
  id: string,
) {
  const lang = actor.profile.language;
  if (kind === "request") {
    const [request] = await exec.query<RequestRow>(
      "select * from request where id=$1",
      [id],
    );
    if (!request || !await isManager(exec, actor, request)) return null;
    return requestStateText(request.state, lang);
  }
  // Права на заявку или задание уже проверены общим фильтром доставки.
  const [card] = await exec.query<{ state: string }>(
    kind === "application"
      ? "select state from access_application where id=$1"
      : "select state from task where id=$1",
    [id],
  );
  if (!card) return null;
  return kind === "task" ? taskStateText(card.state, lang) : applicationStatusText(card.state, lang);
}

const contextKey = "notices.worker_card.context";

export async function workerCardNotice(
  exec: DbExecutor,
  actor: Actor,
  templates: TemplateStore,
  origin: string,
  targets: Targets,
  at: unknown,
  text: string,
) {
  const kind = (["application", "task", "request"] as const).find(
    (candidate) => {
      const id = targets[candidate];
      return typeof id === "string" && isUuid(id);
    },
  );
  if (!kind) return null;
  const id = String(targets[kind]);
  const status = await cardStatus(exec, actor, kind, id);
  if (!status) return null;
  const lang: Lang = actor.profile.language;
  // Старые редакции текста могли содержать удалённое поле.
  const oldText = templates.get(contextKey)?.[lang];
  const footer = t(oldText?.includes("{assignee}") ? undefined : templates, lang, contextKey, {
    date: fmtDate(at),
    status,
  });
  const url = new URL(origin);
  url.searchParams.set("target", `${kind}_${id}`);
  return {
    text: `${text}\n\n${footer}`,
    markup: {
      inline_keyboard: [[{
        text: messageButton(templates, lang, contextKey, "open"),
        web_app: { url: url.toString() },
      }]],
    },
  };
}
