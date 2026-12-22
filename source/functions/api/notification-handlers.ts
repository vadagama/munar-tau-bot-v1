import type { Route } from "./handlers.ts";
import { requireRequest } from "../../core/src/domains/requests/access.ts";
import { requireGateCard } from "../../core/src/domains/access-applications/gate-queries.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import {
  getPreferences,
  noticeAllowed,
  setPreference,
} from "../../core/src/domains/notifications/service.ts";
import type { NoticeOptions } from "../../core/src/domains/notifications/outbox.ts";
import {
  completeFollowup,
  listFailures,
} from "../../core/src/domains/notifications/followup.ts";
export const NOTIFICATION_ROUTES: Route[] = [
  {
    method: "GET",
    path: "/v1/resident/notifications",
    action: "notification.preferences",
    evaluateAs: "effective",
    async handler(ctx) {
      const actor = { ...ctx.actor, assignments: [] };
      const rows = await ctx.deps.db.query<{
        id: string; request_id: string | null; event_ref: NoticeOptions | null;
        audience: NoticeOptions["audience"]; created_at: string;
      }>(
        `select id,request_id,event_ref,audience,created_at from notification
         where recipient_person_id=$1 and is_test=$2 and bot='resident' and audience<>'staff'
           and (request_id is not null or event_ref ?| array['accessApplicationId','incidentId','publicationId','documentId','pollId','initiativeId'])
         order by created_at desc,id desc limit 50`,
        [actor.person.id, actor.person.isTest],
      );
      const items = [];
      for (const row of rows) {
        const appId = row.event_ref?.accessApplicationId;
        const requestId = row.request_id;
        const scoped = row.event_ref;
        const community = scoped && [
          ["incidents", scoped.incidentId], ["publications", scoped.publicationId],
          ["documents", scoped.documentId], ["polls", scoped.pollId], ["initiatives", scoped.initiativeId],
        ].find(([, id]) => id);
        if (!appId && !requestId && !community) continue;
        if (!await noticeAllowed(ctx.deps.db, actor, { ...row.event_ref, audience: row.audience, requestId: requestId ?? undefined })) continue;
        if (community && !appId && !requestId) {
          items.push({ id: row.id, object_id: community[1], kind: community[0], number: null, created_at: row.created_at });
          continue;
        }
        try {
          const card = appId
            ? await requireGateCard(ctx.deps.db, actor, appId)
            : await requireRequest(ctx.deps.db, actor, requestId!);
          items.push({ id: row.id, object_id: card.id, kind: appId ? "application" : "request",
            number: card.number, created_at: row.created_at });
        } catch (error) {
          if (!(error instanceof ApiError) || !["NOT_FOUND", "FORBIDDEN"].includes(error.code)) throw error;
        }
      }
      return { body: { items } };
    },
  },
  {
    method: "GET",
    path: "/v1/notifications/preferences",
    action: "notification.preferences",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await getPreferences(ctx.deps.db, ctx.actor),
    }),
  },
  {
    method: "POST",
    path: "/v1/notifications/preferences",
    action: "notification.preferences",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await setPreference(
        ctx.deps,
        ctx.actor,
        ctx.body.event_type,
        ctx.body.mode,
        ctx.body.language,
      ),
    }),
  },
  {
    method: "GET",
    path: "/v1/notifications/failures",
    action: "notification.failures",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await listFailures(ctx.deps.db, ctx.actor),
    }),
  },
  {
    method: "POST",
    path: "/v1/notifications/followups/:id/complete",
    action: "notification.failures",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await completeFollowup(
        ctx.deps,
        ctx.actor,
        ctx.params.id!,
        ctx.body.result,
      ),
    }),
  },
];
