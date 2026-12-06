import { residentUsername } from "../../core/src/bot/text.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { lockAudience } from "../../core/src/domains/registry/audience-lock.ts";
import {
  acceptInvite,
  acceptInviteForNewTelegram,
  inviteNeedsRegistrationReview,
} from "../../core/src/domains/registrations/service.ts";
import { databaseValidation } from "../../core/src/domains/registry/validation.ts";
import type { ApiDeps } from "./deps.ts";
import { jsonResponse, readJsonBody } from "./http.ts";
import { consent, personalFields } from "./resident-premises-input.ts";
import { PREMISES_PATH, transactionDeps } from "./resident-premises.ts";
import {
  limitResidentRegistration,
  residentRegistrationActor,
  verifiedResidentIdentity,
} from "./resident-registration-auth.ts";

export const INVITE_PREVIEW = PREMISES_PATH + "/invites/preview";
export const INVITE_ACCEPT = PREMISES_PATH + "/invites/accept";

export function invitationToken(
  value: unknown,
  username: string | undefined,
): string {
  if (typeof value !== "string" || value.length > 300) {
    throw new ApiError("VALIDATION_FAILED");
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ApiError("VALIDATION_FAILED", "Вставьте ссылку из бота жителя");
  }
  const start = url.searchParams.getAll("start");
  const match = start.length === 1
    ? /^invite_([a-f0-9]{32})$/.exec(start[0]!)
    : null;
  if (
    url.origin !== "https://t.me" || url.username || url.password ||
    url.pathname.toLowerCase() !==
      "/" + residentUsername(username).toLowerCase() ||
    !match?.[1]
  ) {
    throw new ApiError("VALIDATION_FAILED", "Вставьте ссылку из бота жителя");
  }
  return match[1];
}

export async function handleResidentInvite(
  request: Request,
  origin: string | undefined,
  deps: ApiDeps,
  sub: string,
  sessionId: string,
  preview: boolean,
) {
  const verified = await verifiedResidentIdentity(deps.db, sub, sessionId);
  await limitResidentRegistration(deps.db, verified.telegram_id);
  const body = await readJsonBody(request);
  const token = invitationToken(body.link, deps.residentBotUsername);
  const result = await databaseValidation(() =>
    deps.db.transaction(async (exec) => {
      await lockAudience(exec);
      const identity = await verifiedResidentIdentity(exec, sub, sessionId);
      if (identity.telegram_id !== verified.telegram_id) {
        throw new ApiError("UNAUTHENTICATED");
      }
      const actor = await residentRegistrationActor(
        deps,
        exec,
        identity,
        sub,
        sessionId,
        "POST",
      );
      const [invite] = await exec.query<{
        status: string;
        used_by_profile: string | null;
        is_test: boolean;
        fresh: boolean;
        created_by: string;
      }>(
        `select i.status,i.used_by_profile,n.is_test,(i.expires_at>now()) as fresh,i.created_by
         from invite i join person n on n.id=i.created_by
        where i.token=$1 and i.premises_id is null`,
        [token],
      );
      if (!invite || invite.is_test !== (actor?.person.isTest ?? false)) {
        throw new ApiError("INVALID_TRANSITION");
      }
      if (
        actor && invite.status === "used" &&
        invite.used_by_profile === actor.profile.id
      ) {
        return { state: "accepted" };
      }
      if (
        invite.status !== "active" || !invite.fresh ||
        invite.created_by === actor?.person.id
      ) {
        throw new ApiError("INVALID_TRANSITION");
      }
      if (
        !actor &&
        await inviteNeedsRegistrationReview(exec, identity.telegram_id)
      ) {
        return { state: "review_required" };
      }
      if (preview) {
        return actor ? { state: "confirm" } : {
          state: "register",
          terms: deps.residentRegistrationTerms ?? null,
        };
      }
      const domain = transactionDeps(deps, exec);
      if (actor) await acceptInvite(domain, actor, token);
      else {
        const agreement = consent(deps, body);
        await acceptInviteForNewTelegram(domain, identity.telegram_id, token, {
          ...personalFields(body),
          consent: true,
        }, { consent: agreement, supabaseUserId: sub });
      }
      return { state: "accepted" };
    })
  );
  return jsonResponse(request, origin, 200, result);
}
