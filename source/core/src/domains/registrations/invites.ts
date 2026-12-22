import { lockAudience } from "../registry/audience-lock.ts";
import { templateNotice } from "../../templates/notice.ts";
import { message, messageButton } from "../../templates/message.ts";
import { loadTemplateStore } from "../../templates/store.ts";
import { notifyPerson, notifyTelegram } from "./notifications.ts";
import { btn } from "../../bot/keyboard.ts";
import { langOf } from "../../bot/text.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import { registryScope } from "../registry/access.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { normalizePhone, text, type Row } from "../registry/validation.ts";
import { ruleDeadline } from "../registry/time.ts";
import type { RegistrationConsent } from "./service.ts";

/** ADR-020: приглашение только регистрирует жильца — помещение и роль выбираются при привязке. */
export async function createInvite(
  deps: RegistryDeps,
  actor: Actor,
  source: "owner" | "cabinet" = "owner",
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    if (source === "cabinet") {
      registryScope(actor);
    } else {
      const owners = await exec.query(
        "select id from connection where person_id=$1 and role='owner' and status='active' limit 1",
        [actor.person.id],
      );
      if (!owners.length)
        throw new ApiError(
          "FORBIDDEN",
          "Приглашения доступны собственникам помещений",
        );
    }
    const deadline = await ruleDeadline(exec, "invite_expiry");
    // Токен уходит в Deep Link «?start=invite_<токен>»: Telegram ограничивает
    // payload 64 символами — при превышении клиент молча открывает чат без
    // /start. Один UUID (32 hex) плюс префикс дают 39 символов.
    const token = crypto.randomUUID().replaceAll("-", "");
    const [row] = await exec.query<Row>(
      "insert into invite(created_by,token,expires_at,source) values ($1,$2,$3,$4) returning *",
      [
        actor.person.id,
        token,
        deadline.due.toISOString(),
        source,
      ],
    );
    await exec.query(
      "insert into timer(rule_version_id,entity_id,stage,due_at) values ($1,$2,'invite',$3)",
      [deadline.id, row!.id, deadline.due.toISOString()],
    );
    await recordAudit(
      deps,
      exec,
      actor,
      "registration.invite.create",
      "invite",
      String(row!.id),
      [],
      null,
      { expires_at: deadline.due.toISOString(), source },
    );
    return row!;
  });
}

/** Принятие ссылки сотрудника подтверждается в рабочем боте; собственнику доступна привязка. */
async function notifyInviteRegistered(
  exec: DbExecutor,
  invite: Row,
  personId: string,
  fullName: string,
): Promise<void> {
  if (invite.source === "cabinet") {
    await notifyPerson(exec, String(invite.created_by),
      templateNotice("notices.cabinet_invite_accepted"),
      `${invite.id}:registered`, { bot: "worker", audience: "personal" });
    return;
  }
  const [creator] = await exec.query<Row>(
    "select pr.telegram_user_id,pr.language from profile pr where pr.person_id=$1 and pr.archived_at is null order by pr.id desc limit 1",
    [invite.created_by],
  );
  if (!creator?.telegram_user_id) return;
  const templates = await loadTemplateStore(exec);
  const lang = langOf(creator.language);
  await notifyTelegram(
    exec,
    creator.telegram_user_id,
    {
      text: message(
        templates,
        lang,
        "notices.registrations_service_invite_registered",
        { full_name: fullName },
      ),
      buttons: [[
        btn(
          messageButton(templates, lang, "bot.controls", "bind"),
          `/bind ${personId}`,
        ),
      ]],
    },
    `${invite.id}:registered`,
    "resident",
    templates,
  );
}

/** ADR-020: принятие ссылки помечает приглашение использованным и уведомляет инициатора. */
export async function acceptInvite(
  deps: RegistryDeps,
  actor: Actor,
  token: string,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const [person] = await exec.query<Row>("select id,is_test,status from person where id=$1 for update", [actor.person.id]);
    if (!person || person.status !== "active" || person.is_test !== actor.person.isTest) throw new ApiError("NOT_FOUND");

    const [invite] = await exec.query<Row>(
      "select * from invite where token=$1 for update",
      [token],
    );
    if (invite?.premises_id === null && invite.status === "used" && invite.used_by_profile === actor.profile.id) {
      return { status: "used", invite_id: String(invite.id), source: invite.source };
    }
    if (
      !invite ||
      invite.premises_id !== null ||
      invite.status !== "active" ||
      new Date(String(invite.expires_at)) <= new Date()
    )
      throw new ApiError(
        "INVALID_TRANSITION",
        "Приглашение использовано, отозвано или истекло",
      );
    const [creator] = await exec.query<Row>(
      "select is_test from person where id=$1",
      [invite.created_by],
    );
    if (creator?.is_test !== actor.person.isTest)
      throw new ApiError("NOT_FOUND");
    if (invite.created_by === actor.person.id)
      throw new ApiError("INVALID_TRANSITION", "Собственное приглашение принять нельзя");
    await exec.query(
      "update invite set status='used',used_at=now(),used_by_profile=$2 where id=$1",
      [invite.id, actor.profile.id],
    );
    await recordAudit(
      deps,
      exec,
      actor,
      "registration.invite.accept",
      "invite",
      String(invite.id),
      [],
      null,
      { status: "used" },
    );
    await notifyInviteRegistered(
      exec,
      invite,
      actor.person.id,
      actor.person.fullName,
    );
    return { status: "used", invite_id: String(invite.id), source: invite.source };
  });
}

/** Уже поданная анкета или архивный профиль требуют обычного процесса регистрации. */
export async function inviteNeedsRegistrationReview(exec: DbExecutor, telegramId: string) {
  const [previous] = await exec.query(
    `select 1 from registration where telegram_user_id=$1 and premises_id is null and superseded_by is null
     union all
     select 1 from profile where telegram_user_id=$1 limit 1`, [telegramId],
  );
  return Boolean(previous);
}

/** ADR-020: по ссылке новый пользователь регистрируется без помещения — связь создаёт собственник через /bind. */
export async function acceptInviteForNewTelegram(
  deps: RegistryDeps,
  telegramId: string,
  token: string,
  input: Row,
  options?: { consent: RegistrationConsent; supabaseUserId?: string },
): Promise<Row> {
  if (input.consent !== true)
    throw new ApiError("VALIDATION_FAILED", "Требуется согласие");
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    await exec.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`registration:${telegramId}`]);
    if (await inviteNeedsRegistrationReview(exec, telegramId))
      throw new ApiError("INVALID_TRANSITION", "Проверьте статус существующей анкеты");

    const [invite] = await exec.query<Row>(
      "select * from invite where token=$1 and status='active' and expires_at>now() for update",
      [token],
    );
    if (!invite || invite.premises_id !== null)
      throw new ApiError("INVALID_TRANSITION", "Приглашение недействительно");
    const [creator] = await exec.query<Row>(
      "select is_test from person where id=$1",
      [invite.created_by],
    );
    if (!creator || creator.is_test !== false)
      throw new ApiError("NOT_FOUND");
    if (input.language !== "ru" && input.language !== "kk") throw new ApiError("VALIDATION_FAILED");
    const fullName = text(input, "full_name");
    const [person] = await exec.query<Row>(
      "insert into person(full_name,phone_e164) values ($1,$2) returning *",
      [fullName, normalizePhone(input.phone_e164)],
    );
    const [profile] = await exec.query<Row>(
      "insert into profile(person_id,telegram_user_id,language,supabase_user_id) values ($1,$2,$3,$4) returning *",
      [person!.id, telegramId, input.language, options?.supabaseUserId ?? null],
    );
    const [registration] = await exec.query<Row>(
      `insert into registration(person_id,draft,source,telegram_user_id,state,checker_id,decided_at,decided_reason,is_test)
      values ($1,$2::text::jsonb,'bot',$3,'approved',$4,now(),$5,false) returning id`,
      [
        person!.id,
        JSON.stringify({
          full_name: fullName,
          phone_e164: normalizePhone(input.phone_e164),
          language: input.language,
          consent: true,
          ...(options ? { terms_version: options.consent.version, consent_at: options.consent.acceptedAt } : {}),
        }),
        telegramId,
        invite.created_by,
        invite.source === "cabinet" ? "Приглашение сотрудника" : "Приглашение собственника",
      ],
    );
    await exec.query(
      "update invite set status='used',used_at=now(),used_by_profile=$2 where id=$1",
      [invite.id, profile!.id],
    );
    const actor: Actor = {
      person: {
        id: String(person!.id),
        fullName: String(person!.full_name),
        status: "active",
        isTest: false,
      },
      profile: {
        id: String(profile!.id),
        personId: String(person!.id),
        language: input.language as "ru" | "kk",
        isTest: false,
      },
      assignments: [],
      emulation: null,
    };
    await recordAudit(
      deps,
      exec,
      actor,
      "registration.invite.accept",
      "invite",
      String(invite.id),
      [],
      null,
      { status: "used" },
    );
    await notifyInviteRegistered(
      exec,
      invite,
      String(person!.id),
      String(person!.full_name),
    );
    return {
      status: "used",
      invite_id: String(invite.id),
      registration_id: String(registration!.id),
      source: invite.source,
    };
  });
}

/** ADR-020: отзыв неиспользованной ссылки без причины; получатель ещё не зарегистрирован. */
export async function revokeInvite(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  source: "owner" | "cabinet" = "owner",
): Promise<void> {
  await deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    if (source === "cabinet") registryScope(actor);
    const [row] = await exec.query<Row>(
      "select * from invite where id=$1 and source=$2 for update",
      [id, source],
    );
    if (!row || row.created_by !== actor.person.id)
      throw new ApiError("NOT_FOUND");
    if (row.status !== "active" || new Date(String(row.expires_at)) <= new Date())
      throw new ApiError(
        "INVALID_TRANSITION",
        "Приглашение уже не активно",
      );
    await exec.query("update invite set status='revoked' where id=$1", [id]);
    await recordAudit(
      deps,
      exec,
      actor,
      "registration.invite.revoke",
      "invite",
      id,
      [],
      { status: "active" },
      { status: "revoked" },
    );
  });
}
