import { message, safeBlock } from "../../templates/message.ts";
import {
  loadTemplateStore,
  type TemplateStore,
} from "../../templates/store.ts";
import { ruleContract } from "../timing/contracts.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { jsonValue } from "../registry/validation.ts";
import type { RuleParams } from "../registry/time.ts";
import { digestWindow, type EventType } from "./policy.ts";
import { noticeAllowed, preference, recipientActor } from "./service.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { fmtDay } from "../../bot/text.ts";
import { enqueuePublicationFiles } from "./publication-files.ts";
export interface DigestItem {
  id: string;
  text: string;
  building_ids: string[];
  event_type: EventType;
  is_test: boolean;
  /** Бот, которым сводка доставляется по умолчанию (ADR-009). */
  bot?: string;
  event_ref?: import("./service.ts").NoticeOptions;
  dedup_key?: string;
}
export async function digestText(
  exec: DbExecutor,
  actor: Actor,
  items: DigestItem[],
  day?: string,
  templates?: TemplateStore,
): Promise<string | null> {
  const visible: string[] = [];
  for (const item of items) {
    if (
      await preference(exec, actor.person.id, item.event_type) !== "off" &&
      await noticeAllowed(exec, actor, {
        ...jsonValue<import("./service.ts").NoticeOptions>(
          item.event_ref ?? {},
        ),
        audience: "publication",
        buildingIds: item.building_ids,
        isTest: item.is_test,
      })
    ) {
      const text = item.text;
      visible.push(text.length > 160 ? `${text.slice(0, 160)}…` : text);
    }
  }
  return visible.length
    ? message(
      templates,
      actor.profile.language,
      day ? "messages.notices.digest_dated" : "messages.notices.digest",
      {
        date: day ? fmtDay(day) : "",
        items: safeBlock(visible.map((text) => `• ${text}`).join("\n\n")),
      },
    )
    : null;
}
export async function sweepDigests(
  deps: RegistryDeps,
  now = new Date(),
  deadline = Date.now() + 45000,
): Promise<number> {
  return deps.db.transaction(async (exec) => {
    const [schedule] = await exec.query<{ params: RuleParams }>(
      "select v.params from time_rule r join time_rule_version v on v.rule_id=r.id where r.key='work_schedule' order by v.version desc limit 1",
    );
    if (!schedule) return 0;
    ruleContract("work_schedule", schedule.params);
    const day = digestWindow(now, jsonValue<RuleParams>(schedule.params));
    if (!day) return 0;
    const people = await exec.query<{ recipient_person_id: string }>(
      "select distinct recipient_person_id from notification_digest_item d where consumed_at is null and not exists(select 1 from notification_digest_run r where r.person_id=d.recipient_person_id and r.local_day=$1::date and r.completed_at is not null) order by recipient_person_id limit 20",
      [day],
    );
    const templates = await loadTemplateStore(exec);
    let count = 0;
    for (const p of people) {
      if (Date.now() >= deadline) break;
      const claimed = await exec.query<{ cutoff_at: string; pages: number }>(
        "insert into notification_digest_run(person_id,local_day) values ($1,$2) on conflict(person_id,local_day) do update set pages=notification_digest_run.pages+1 where notification_digest_run.completed_at is null returning cutoff_at,pages",
        [p.recipient_person_id, day],
      );
      if (!claimed.length) continue;
      const items = await exec.query<DigestItem>(
        "select * from notification_digest_item where recipient_person_id=$1 and consumed_at is null and created_at<=$2 order by created_at for update limit 20",
        [p.recipient_person_id, claimed[0]!.cutoff_at],
      );
      const actor = await recipientActor(exec, p.recipient_person_id),
        text = actor
          ? await digestText(exec, actor, items, day, templates)
          : null;
      if (actor && text) {
        // Сводка уходит боту сотрудников только когда все её элементы — служебные
        // события; смешанная или жительская сводка — боту жителей (ADR-009).
        const bot = items.every((i) => i.bot === "worker")
          ? "worker"
          : "resident";
        await exec.query(
          `insert into notification(telegram_user_id,text,dedup_key,recipient_person_id,channel,event_type,event_ref,priority,is_test,bot) select telegram_user_id,$2,$3,person_id,case when is_test then 'simulator' else 'telegram' end,'digest',$4::text::jsonb,2,is_test,$5 from profile where id=$1 on conflict(dedup_key) do nothing`,
          [
            actor.profile.id,
            text,
            `digest:${p.recipient_person_id}:${day}:${claimed[0]!.pages}`,
            JSON.stringify({ items, day }),
            bot,
          ],
        );
        for (const item of items) {
          const ref = jsonValue<import("./service.ts").NoticeOptions>(item.event_ref ?? {});
          if (!ref.publicationId || await preference(exec, actor.person.id, item.event_type) === "off") continue;
          const deliveryRef = { ...ref, audience: "publication" as const, buildingIds: item.building_ids, isTest: item.is_test };
          if (!await noticeAllowed(exec, actor, deliveryRef)) continue;
          await enqueuePublicationFiles(exec, actor.profile.id, item.dedup_key ?? item.id, item.event_type, deliveryRef, 2);
        }
        count++;
      }
      await exec.query(
        "update notification_digest_item set consumed_at=now() where id=any($1::uuid[])",
        [items.map((i) => i.id)],
      );
      await exec.query(
        "update notification_digest_run set completed_at=now() where person_id=$1 and local_day=$2 and not exists(select 1 from notification_digest_item where recipient_person_id=$1 and consumed_at is null and created_at<=$3)",
        [p.recipient_person_id, day, claimed[0]!.cutoff_at],
      );
    }
    return count;
  });
}
