import { reportStep } from "./reports.ts";
import { initiativeStep } from "./initiatives.ts";
import { loadDialog,saveDialog } from "./dialog.ts";
import { pollStep } from "./polls.ts";
import { documentStep } from "./documents.ts";
import { navigationReply } from "./navigation.ts";
import { staffRequestStep } from "./staff-requests.ts";
import { workerHelp, workerWelcome } from "./help.ts";
import { loadTemplateStore } from "../templates/store.ts";
import { incidentStep } from "./incidents.ts";
import { notificationStep } from "./notifications.ts";
import { taskStep } from "./tasks.ts";
import type { DbExecutor } from "../db/client.ts";
import { registrationScenarios } from "./registration.ts";
import { requestStep } from "./requests.ts";
import { applicationStep, staffApplicationStep } from "./access-applications.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import { ApiError } from "../errors/api.ts";
export function botScenarios(deps: RegistryDeps) {
  const scenarios = registrationScenarios(deps);
  for (const id of ["requests","tasks","incidents","staff-requests","documents","polls","initiatives","reports","access-applications","staff-applications"]) scenarios.register({
    id,
    description: id === "access-applications" || id === "staff-applications" ? "ZAY: заявки на доступ" : id === "reports" ? "REP: моя работа и опубликованные планы" : id === "initiatives" ? "IDEA/MOD: инициативы и оспаривания" : id === "polls" ? "POL: информационные опросы" : id === "documents" ? "DOC/WRK: документы и обязанности" : id === "requests" ? "REQ/SHR/MSG: обращения и переписка" : id === "incidents" ? "EMG/PUB: аварии и публикации" : "WRK: задания исполнителя",
    run: async (input, ctx) => {
      if (
        !ctx.actor?.emulation || !ctx.actor.person.isTest
      ) throw new ApiError("FORBIDDEN");
      const [profile] = await (ctx.executor ?? deps.db).query<
        { telegram_user_id: string }
      >("select telegram_user_id from profile where id=$1 and is_test=true", [
        ctx.profileId,
      ]);
      if (!profile) throw new ApiError("FORBIDDEN");
      const exec = ctx.executor;
      const d = exec
        ? {
          ...deps,
          db: {
            ...deps.db,
            query: exec.query.bind(exec),
            transaction: <T>(fn: (e: DbExecutor) => Promise<T>) => fn(exec),
          },
        }
        : deps;
      const step = id === "staff-applications" ? staffApplicationStep : id === "access-applications" ? applicationStep : id === "reports" ? reportStep : id === "initiatives" ? initiativeStep : id === "polls" ? pollStep : id === "documents" ? documentStep : id === "staff-requests" ? staffRequestStep : id === "requests"
        ? requestStep
        : id === "incidents"
        ? incidentStep
        : taskStep;
      d.bot = ["tasks","staff-requests","staff-applications"].includes(id) ? "worker" : ctx.bot ?? "resident";
      const templates = await loadTemplateStore(ctx.executor ?? deps.db);
      const command = input.trim();
      if (id === "tasks" && ["/help", "/start", "/cancel"].includes(command)) {
        const telegramId = String(profile.telegram_user_id);
        await loadDialog(d.db, telegramId, "worker", ctx.actor.profile.id, ctx.actor.emulation.sessionId);
        await saveDialog(d.db, telegramId, "worker", {});
        const lang = ctx.actor.profile.language;
        const reply = command === "/start" ? workerWelcome(lang, templates) : workerHelp(lang, templates);
        return navigationReply(reply, id, lang, templates, input);
      }
      const reply = await step({...d, templates}, String(profile.telegram_user_id), input, ctx.actor);
      return navigationReply(reply,id,ctx.actor.profile.language,templates,input);
    },
  });
  scenarios.register({id:"notifications",description:"NTF: настройки уведомлений",run:async(input,ctx)=>{
    if(!ctx.actor?.emulation || !ctx.actor.person.isTest) throw new ApiError("FORBIDDEN");
    const exec=ctx.executor;
    const d=exec ? {...deps,db:{...deps.db,query:exec.query.bind(exec),transaction:<T>(fn:(e:DbExecutor)=>Promise<T>)=>fn(exec)}} : deps;
    const templates = await loadTemplateStore(ctx.executor ?? deps.db);
    const [profile]=await d.db.query<{telegram_user_id:string}>("select telegram_user_id from profile where id=$1 and is_test=true",[ctx.profileId]);
    if(!profile)throw new ApiError('FORBIDDEN');
    const reply = await notificationStep({...d, templates,bot:ctx.bot},String(profile.telegram_user_id),input,ctx.actor);
    return reply;
  }});
  return scenarios;
}
