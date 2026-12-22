import { residentInviteToken, residentUsername } from "../../core/src/bot/text.ts";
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
  type ResidentIdentity,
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
  const starts = [...url.searchParams.getAll("start"), ...url.searchParams.getAll("startapp")];
  const token = starts.length === 1 ? residentInviteToken(starts[0]!) : undefined;
  if (
    url.origin !== "https://t.me" || url.username || url.password ||
    url.pathname.toLowerCase() !==
      "/" + residentUsername(username).toLowerCase() ||
    !token
  ) {
    throw new ApiError("VALIDATION_FAILED", "Вставьте ссылку из бота жителя");
  }
  return token;
}

export async function handleResidentInvite(
  request: Request,
  origin: string | undefined,
  deps: ApiDeps,
  auth: ResidentIdentity,
  preview: boolean,
) {
  const verified = await auth.identify(deps.db);
  await limitResidentRegistration(deps.db, verified.telegram_id);
  const body = await readJsonBody(request);
  const token = invitationToken(body.link, deps.residentBotUsername);
  const result = await databaseValidation(() =>
    deps.db.transaction(async (exec) => {
      await lockAudience(exec);
      const identity = await auth.identify(exec);
      if (identity.telegram_id !== verified.telegram_id) {
        throw new ApiError("UNAUTHENTICATED");
      }
      const actor = await auth.resolveActor(exec, identity, "POST");
      const [invite] = await exec.query<{
        status: string;
        used_by_profile: string | null;
        is_test: boolean;
        fresh: boolean;
        source: string;
        created_by: string;
      }>(
        `select i.status,i.source,i.used_by_profile,n.is_test,(i.expires_at>now()) as fresh,i.created_by
         from invite i join person n on n.id=i.created_by
        where i.token=$1 and i.premises_id is null`,
        [token],
      );
      if (!invite || invite.is_test !== (actor?.person.isTest ?? false)) {
        throw new ApiError("INVALID_TRANSITION");
      }
      const accepted = invite.source === "cabinet" ? { state: "accepted", source: "cabinet" } : { state: "accepted" };
      if (
        actor && invite.status === "used" &&
        invite.used_by_profile === actor.profile.id
      ) {
        return accepted;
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
        }, { consent: agreement, supabaseUserId: auth.supabaseUserId });
      }
      return accepted;
    })
  );
  return jsonResponse(request, origin, 200, result);
}
