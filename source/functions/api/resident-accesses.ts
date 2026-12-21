import { sortAddressRows } from "../../core/src/locales/registry.ts";
import {
  disputableConnection,
  disputeResidentConnection,
} from "../../core/src/domains/registrations/connection-dispute.ts";
import { residentDeepLink } from "../../core/src/bot/text.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import {
  bindResident,
  createInvite,
  reviewRegistration,
  revokeInvite,
  revokeOwnConnection,
} from "../../core/src/domains/registrations/service.ts";
import { type Row, text } from "../../core/src/domains/registry/validation.ts";
import type { RouteContext } from "./handlers.ts";
import { expectedVersion, uuid } from "./resident-premises-input.ts";
import {
  details,
  ownerParams,
  residentRoute,
  residentWrite,
} from "./resident-premises.ts";

const owned = `p.is_test=$2 and p.status='active' and exists
  (select 1 from connection o where o.person_id=$1 and o.premises_id=p.id and o.status='active' and o.role='owner')`;
const reviewing =
  "r.role='tenant' and r.review_stage='owner' and r.state in ('pending_review','need_clarification')";
const disputable = `r.state='approved' and r.role<>'owner' and exists
  (select 1 from connection c where c.id=r.connection_id and c.premises_id=p.id
    and c.person_id=r.person_id and c.status='active' and c.role<>'owner'
    and c.confirmed_by is not null and c.confirmed_by<>$1)`;

async function requireOwner(exec: DbExecutor, ctx: RouteContext, id?: string) {
  const [found] = await exec.query(
    `select p.id from premises p where ${owned} and ($3::uuid is null or p.id=$3) limit 1`,
    [...ownerParams(ctx), id ?? null],
  );
  if (!found) throw new ApiError(id ? "NOT_FOUND" : "FORBIDDEN");
}

function inviteDto(ctx: RouteContext, invite: Row) {
  return {
    id: invite.id,
    expires_at: invite.expires_at,
    link: residentDeepLink(
      `invite_${invite.token}`,
      ctx.deps.residentBotUsername,
    ),
  };
}

async function reviewCard(exec: DbExecutor, ctx: RouteContext, id: string) {
  const [row] = await exec.query<Row>(
    `select r.id,r.version,r.state,r.role,r.draft->>'full_name' as full_name,
            ${reviewing} as can_review,${disputable} as can_dispute,${details}
       from registration r join premises p on p.id=r.premises_id join building b on b.id=p.building_id
      where ${owned} and r.id=$3 and r.is_test=$2 and r.superseded_by is null
        and ((${reviewing}) or (${disputable}))`,
    [...ownerParams(ctx), id],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  return row;
}

type InviteSource = "owner" | "cabinet";

export async function issueInvitation(ctx: RouteContext, source: InviteSource) {
  const operation = source === "owner" ? "resident.invite.create" : "cabinet.invite.create";
  const result = await residentWrite(ctx, operation, {}, async (exec, domain) => {
    if (source === "owner") await requireOwner(exec, ctx);
    const row = await createInvite(domain, ctx.realActor, source);
    return { id: row.id };
  });
  if (source === "owner") await requireOwner(ctx.deps.db, ctx);
  const [row] = await ctx.deps.db.query<Row>(
    "select id,token,expires_at from invite where id=$1 and created_by=$2 and status='active' and expires_at>now() and source=$3",
    [result.id, ctx.realActor.person.id, source],
  );
  if (!row) throw new ApiError("INVALID_TRANSITION");
  return { status: 201, body: inviteDto(ctx, row) };
}

export async function withdrawInvitation(ctx: RouteContext, source: InviteSource) {
  const id = uuid(ctx.params.id);
  const operation = source === "owner" ? "resident.invite.revoke" : "cabinet.invite.revoke";
  await residentWrite(ctx, operation, { id }, async (exec, domain) => {
    if (source === "owner") await requireOwner(exec, ctx);
    await revokeInvite(domain, ctx.realActor, id, source);
    return { id };
  });
  return { body: { id } };
}

export const RESIDENT_ACCESS_ROUTES = [
  residentRoute("GET", "/accesses", async (ctx) => {
    const params = ownerParams(ctx);
    const [rooms, connections, invitations, candidates, reviews] = await Promise
      .all([
        ctx.deps.db.query(
          `select ${details} from premises p join building b on b.id=p.building_id where ${owned}
          order by b.code,p.kind,p.number`,
          params,
        ),
        ctx.deps.db.query(
          `select c.id,c.role,n.full_name,coalesce(c.confirmed_by=$1,false) as can_revoke,${details},
                (${disputableConnection}) as can_dispute
           from connection c join premises p on p.id=c.premises_id
           join building b on b.id=p.building_id join person n on n.id=c.person_id
          where ${owned} and n.is_test=$2 and c.status='active' and c.role<>'owner'
          order by b.code,p.number,n.full_name,c.id`,
          params,
        ),
        ctx.deps.db.query<Row>(
          `select i.id,i.token,i.expires_at from invite i where i.created_by=$1 and i.source='owner' and i.status='active'
          and i.premises_id is null and i.expires_at>now() and exists(select 1 from premises p where ${owned})
          order by i.created_at,i.id`,
          params,
        ),
        ctx.deps.db.query(
          `select distinct n.id,n.full_name from invite i
           join profile pr on pr.id=i.used_by_profile and pr.archived_at is null
           join person n on n.id=pr.person_id
          where i.created_by=$1 and i.source='owner' and i.status='used' and i.premises_id is null and n.status='active'
            and n.is_test=$2 and n.id<>$1 and exists(
              select 1 from premises p where ${owned} and not exists
               (select 1 from connection c where c.person_id=n.id and c.premises_id=p.id and c.status='active')
            )
          order by n.full_name,n.id`,
          params,
        ),
        ctx.deps.db.query(
          `select r.id,r.role,r.draft->>'full_name' as full_name,${details}
           from registration r join premises p on p.id=r.premises_id join building b on b.id=p.building_id
          where ${owned} and r.is_test=$2 and r.superseded_by is null and ${reviewing}
          order by r.created_at,r.id`,
          params,
        ),
      ]);
    return {
      body: {
        rooms: sortAddressRows(rooms, "code", "kind", "number"),
        connections: sortAddressRows(connections, "code", "number"),
        invitations: invitations.map((row) => inviteDto(ctx, row)),
        candidates,
        reviews,
      },
    };
  }),
  residentRoute("POST", "/invites", ctx => issueInvitation(ctx, "owner")),
  residentRoute("POST", "/invites/:id/revoke", ctx => withdrawInvitation(ctx, "owner")),
  residentRoute("POST", "/:id/bindings", async (ctx) => {
    const input = {
      premises_id: uuid(ctx.params.id),
      person_id: uuid(ctx.body.person_id),
      role: text(ctx.body, "role"),
    };
    const result = await residentWrite(
      ctx,
      "resident.premises.bind",
      input,
      async (exec, domain) => {
        await requireOwner(exec, ctx, input.premises_id);
        const row = await bindResident(domain, ctx.realActor, input);
        return { id: row.id };
      },
    );
    return { status: 201, body: result };
  }),
  residentRoute("POST", "/:id/accesses/:connectionId/revoke", async (ctx) => {
    const roomId = uuid(ctx.params.id);
    const id = uuid(ctx.params.connectionId);
    const reason = text(ctx.body, "reason");
    await residentWrite(
      ctx,
      "resident.premises.revoke",
      { roomId, id, reason },
      async (exec, domain) => {
        await requireOwner(exec, ctx, roomId);
        const [link] = await exec.query(
          "select id from connection where id=$1 and premises_id=$2",
          [id, roomId],
        );
        if (!link) throw new ApiError("NOT_FOUND");
        await revokeOwnConnection(domain, ctx.realActor, id, reason);
        return { id };
      },
    );
    return { body: { id } };
  }),
  residentRoute("POST", "/accesses/:id/dispute", async (ctx) => {
    const id = uuid(ctx.params.id);
    const reason = text(ctx.body, "reason");
    const result = await residentWrite(ctx, "resident.premises.dispute", {
      id,
      reason,
    }, async (_exec, domain) => {
      const row = await disputeResidentConnection(
        domain,
        ctx.realActor,
        id,
        reason,
      );
      return { id: row.id, state: row.state };
    });
    return { body: result };
  }),
  residentRoute("GET", "/reviews/:id", async (ctx) => ({
    body: await reviewCard(ctx.deps.db, ctx, uuid(ctx.params.id)),
  })),
  residentRoute("POST", "/reviews/:id/decision", async (ctx) => {
    const id = uuid(ctx.params.id);
    const decision = ctx.body.decision;
    if (
      decision !== "approve" && decision !== "reject" && decision !== "dispute"
    ) throw new ApiError("VALIDATION_FAILED");
    const reason = decision === "approve" ? null : text(ctx.body, "reason");
    const expected_version = expectedVersion(ctx.body.expected_version);
    const result = await residentWrite(ctx, "resident.premises.review", {
      id,
      decision,
      reason,
      expected_version,
    }, async (exec, domain) => {
      const row = await reviewCard(exec, ctx, id);
      if (decision === "dispute" ? !row.can_dispute : !row.can_review) {
        throw new ApiError("INVALID_TRANSITION");
      }
      const updated = await reviewRegistration(
        domain,
        ctx.realActor,
        id,
        decision,
        { expected_version, reason },
        true,
      );
      return { id, state: updated.state };
    });
    return { body: result };
  }),
];
