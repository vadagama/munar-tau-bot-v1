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
type Assignment = { state: string; assignee_name: string | null };

async function cardContext(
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
    const people = await exec.query<{ full_name: string }>(
      `select distinct p.full_name from task t
       join person p on p.id=t.assignee_person_id
       where t.request_id=$1 and t.is_test=$2 and t.state<>'canceled'
       order by p.full_name limit 4`,
      [id, request.is_test],
    );
    const names = people.slice(0, 3).map(({ full_name }) => full_name);
    if (people.length > 3) names.push("…");
    return {
      status: requestStateText(request.state, lang),
      assignee: names.join(", "),
    };
  }
  // Права на заявку или задание уже проверены общим фильтром доставки.
  const [card] = await exec.query<Assignment>(
    kind === "application"
      ? `select a.state,p.full_name as assignee_name from access_application a
         left join person p on p.id=a.assigned_person_id where a.id=$1`
      : `select t.state,p.full_name as assignee_name from task t
         left join person p on p.id=t.assignee_person_id where t.id=$1`,
    [id],
  );
  if (!card) return null;
  const status = kind === "task" ? taskStateText(card.state, lang) : t(
    undefined,
    lang,
    `access_application.${card.state === "new" ? "submitted" : card.state}`,
  );
  return { status, assignee: card.assignee_name };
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
  const context = await cardContext(exec, actor, kind, id);
  if (!context) return null;
  const lang: Lang = actor.profile.language;
  const footer = t(templates, lang, contextKey, {
    date: fmtDate(at),
    status: context.status,
    assignee: context.assignee ||
      t(templates, lang, "notices.worker_card.unassigned"),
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
