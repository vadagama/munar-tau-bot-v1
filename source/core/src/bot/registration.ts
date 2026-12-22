import { lockAudience } from "../domains/registry/audience-lock.ts";
import { houseChoice, premiseChoice, validHouseChoice, validPremiseChoice } from "./building-hints.ts";
import { navigationReply } from "./navigation.ts";
import { loadDialog, readDialog, saveDialog } from "./dialog.ts";
import { message, messageButton, safeBlock } from "../templates/message.ts";
import { BotTemplateError } from "./bot-errors.ts";
import type { TemplateStore } from "../templates/store.ts";
import { jsonValue, normalizePhone, type Row } from "../domains/registry/validation.ts";
import type { Actor } from "../pdp/types.ts";
import { withoutRootAuthority } from "../pdp/roles.ts";
import type { DbExecutor } from "../db/client.ts";
import { ApiError } from "../errors/api.ts";
import { SqlAdminRepo } from "../domains/admin/repo.ts";
import { buildActorForProfile } from "../domains/admin/actor-service.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import {
  acceptInvite,
  acceptInviteForNewTelegram,
  submitRegistration,
} from "../domains/registrations/service.ts";
import { menuCommand, registrationHelp, welcomeText } from "./help.ts";
import { type BotReply, btn } from "./keyboard.ts";
import { type Lang, langOf, numbered, resolveRef } from "./text.ts";
import type { RegistrationDialog } from "./registration-dialog.ts";
import { registrationLines, confirmationText } from "./registration-text.ts";
import {
  registeredStatus,
  showStatus,
  listObjects,
  fixProfile,
  deleteProfile,
} from "./registration-profile.ts";
import {
  askBuilding,
  addPremises,
  selectLinkedPremises,
  selectBuilding,
  selectKind,
  selectNumber,
  selectRole,
} from "./registration-premises.ts";
import { listAccesses, decideAccess, finishAccessDecision } from "./registration-owner.ts";
import { inviteResident, bindInvitedResident } from "./registration-invites.ts";

export async function actorForTelegram(
  deps: RegistryDeps,
  telegramId: string,
): Promise<Actor | null> {
  const [p] = await deps.db.query<{ id: string }>(
    "select pr.id from profile pr join person n on n.id=pr.person_id where pr.telegram_user_id=$1 and pr.archived_at is null and n.status='active'",
    [telegramId],
  );
  if (!p) return null;
  const repo = new SqlAdminRepo();
  const profile = await repo.getProfile(deps.db, p.id);
  return profile
    ? withoutRootAuthority(await buildActorForProfile(repo, deps.db, profile, new Date()))
    : null;
}
/** Актёр по person_id — публикация альбома переписки от имени отправителя. */
export async function actorForPerson(
  deps: RegistryDeps,
  personId: string,
): Promise<Actor | null> {
  const [p] = await deps.db.query<{ id: string }>(
    "select pr.id from profile pr join person n on n.id=pr.person_id where pr.person_id=$1 and pr.archived_at is null and n.status='active'",
    [personId],
  );
  if (!p) return null;
  const repo = new SqlAdminRepo();
  const profile = await repo.getProfile(deps.db, p.id);
  return profile
    ? withoutRootAuthority(await buildActorForProfile(repo, deps.db, profile, new Date()))
    : null;
}

function scopedDeps(deps: RegistryDeps, exec: DbExecutor): RegistryDeps {
  return {
    ...deps,
    db: {
      ...deps.db,
      query: exec.query.bind(exec),
      transaction: <T>(fn: (e: DbExecutor) => Promise<T>) => fn(exec),
    },
  };
}

/** Единственная анкета для Telegram и эмуляции; состояние диалога — PostgreSQL. */
export async function registrationStep(
  deps: RegistryDeps,
  telegramId: string,
  input: string,
  providedActor?: Actor,
): Promise<BotReply> {
  return deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const d = scopedDeps(deps, exec);
    const actor = providedActor ?? (await actorForTelegram(d, telegramId));
    const bot = deps.bot ?? "resident";
    const choiceAttempt = input.trim().startsWith("/start house_");
    const choice = houseChoice(input);
    const premiseAttempt = input.trim().startsWith("/start premise_");
    const premiseLink = premiseChoice(input);
    const expiredChoice = (language: Lang): BotReply => ({
      text: message(deps.templates, language, "message.registration.building_choice_expired"),
      buttons: [[btn(messageButton(deps.templates, language, "bot.controls", "cancel"), "/cancel")]],
    });
    const expiredPremiseChoice = (language: Lang): BotReply => ({
      text: message(deps.templates, language, "message.registration.premise_choice_expired"),
      buttons: [[btn(messageButton(deps.templates, language, "bot.controls", "cancel"), "/cancel")]],
    });
    // Проверяем старые ссылки до loadDialog: они не должны переключать чужой сценарий.
    if (choiceAttempt && !validHouseChoice(await readDialog(exec, telegramId, bot), choice)) {
      return expiredChoice(langOf(actor?.profile.language));
    }
    if (premiseAttempt && !validPremiseChoice(await readDialog(exec, telegramId, bot), premiseLink)) {
      return expiredPremiseChoice(langOf(actor?.profile.language));
    }
    const state = await loadDialog(exec, telegramId, bot, actor?.profile.id ?? null, actor?.emulation?.sessionId ?? null, "registration");
    // Язык подачи: выбранный в диалоге, иначе язык профиля, иначе русский.
    const L: Lang = langOf(state.language ?? actor?.profile.language);
    if (choiceAttempt) {
      if (!validHouseChoice(state, choice)) return expiredChoice(L);
      input = choice!.id;
    }
    if (premiseAttempt) {
      if (!validPremiseChoice(state, premiseLink)) return expiredPremiseChoice(L);
      input = premiseLink!.id;
    }
    const help = () => registrationHelp(L, deps.templates);
    const save = async (reply: BotReply) => {
      await saveDialog(exec, telegramId, bot, state);
      return reply;
    };
    input = menuCommand(input, deps.templates) ?? input;
    const parts = input.trim().split(/\s+/),
      cmd = parts[0];
    if (cmd === "/cancel") {
      for (const key of Object.keys(state)) delete state[key];
      // Отмена ведёт в главное меню (как /start), а не в справку.
      return save(navigationReply(welcomeText(L, deps.templates), "registration", L, deps.templates, cmd));
    }
    if (cmd === "/start" && !parts[1]?.startsWith("invite_")) {
      for (const key of Object.keys(state)) delete state[key];
      return save(navigationReply(welcomeText(L, deps.templates), "registration", L, deps.templates, cmd));
    }
    const dialog: RegistrationDialog = { deps: d, exec, actor, telegramId, state, L, save, parts, cmd };
    if (cmd === "/status") return showStatus(dialog);
    if (cmd === "/pending" || cmd === "/accesses") return listAccesses(dialog);
    if (cmd === "/objects") return listObjects(dialog);
    if (cmd === "/invite") return inviteResident(dialog);
    if (cmd === "/bind") return bindInvitedResident(dialog);
    if (["/approve", "/reject", "/dispute", "/revoke", "/revokeinvite"].includes(cmd ?? "")) {
      return decideAccess(dialog);
    }
    if (cmd === "/add") return addPremises(dialog);
    if (
      cmd === "/register" ||
      cmd === "/edit" ||
      (cmd === "/start" && parts[1]?.startsWith("invite_"))
    ) {
      if (cmd === "/start" && actor) {
        // ADR-020: зарегистрированный пользователь по ссылке — consume без мастера:
        // подтверждает личность, инициатор уведомляется о возможности привязки.
        let accepted: Row;
        try {
          accepted = await acceptInvite(d, actor, parts[1]!.slice(7));
        } catch (error) {
          if (
            error instanceof ApiError &&
            (error.code === "INVALID_TRANSITION" || error.code === "NOT_FOUND")
          ) {
            return save(
              message(deps.templates, L, "message.registration.invite_invalid"),
            );
          }
          throw error;
        }
        for (const key of Object.keys(state)) delete state[key];
        return save(
          message(deps.templates, L, accepted.source === "cabinet" ? "message.registration.cabinet_invite_done" : "message.registration.invite_existing"),
        );
      }
      // У уже поданной анкеты показываем статус, в том числе при переходе по приглашению.
      if (cmd === "/register" || cmd === "/start") {
        const rows = await exec.query<Row>(
          `select r.id,r.state,r.confirmed_draft,r.decided_reason,r.review_stage,r.draft,r.role,r.person_id,r.premises_id,p.kind,p.number,b.code,b.name,r.created_at
          from registration r left join premises p on p.id=r.premises_id left join building_with_address b on b.id=p.building_id
          where (r.telegram_user_id=$1 or r.person_id=$2)
          and r.superseded_by is null and r.state in ('pending_review','need_clarification','approved','rejected')
          order by r.created_at desc limit 20`,
          [telegramId, actor?.person.id ?? null],
        );
        if (rows.length) {
          const primary = rows.find(r => r.state === "approved" && !r.premises_id);
          if (primary) {
            const { text, key } = await registeredStatus(exec, deps, L, primary, {
              register: true,
              actor,
            });
            return save({
              text,
              buttons: ["status", "fix", "add", "delete"].map((id) => [
                btn(messageButton(deps.templates, L, key, id), "/" + id),
              ]),
            });
          }
          const hasApproved = rows.some((r) => r.state === "approved");
          const key = hasApproved
            ? "message.registration.already_registered"
            : "message.registration.already_applied";
          return save({
            text: message(deps.templates, L, key, {
              registrations: safeBlock(
                numbered(registrationLines(rows, L, deps.templates)),
              ),
            }),
            buttons: ["status", "fix", "add", "delete"].map((id) => [
              btn(messageButton(deps.templates, L, key, id), "/" + id),
            ]),
          });
        }
      }
      if (cmd === "/edit") {
        // Номер резолвим до очистки состояния: status_options ещё живы.
        if (!parts[1]) {
          throw new BotTemplateError(
            "VALIDATION_FAILED",
            message(deps.templates, L, "registration.ukazhite_nomer_iz_status"),
          );
        }
        const id = resolveRef(parts[1], [state.status_options as string[]]);
        if (!id) {
          throw new BotTemplateError(
            "VALIDATION_FAILED",
            message(
              deps.templates,
              L,
              "registration.ne_ponyal_ssylku_otkroyte_status_i_ukazhite",
            ),
          );
        }
        const [registration] = await exec.query<Row>(
          "select id,premises_id,version from registration where id=$1 and telegram_user_id=$2 and superseded_by is null and state in ('pending_review','need_clarification','rejected','approved')",
          [id, telegramId],
        );
        if (!registration) throw new ApiError("NOT_FOUND");
        for (const key of Object.keys(state)) delete state[key];
        state.registration_id = id;
        state.expected_version = registration.version;
        // Анкета-минимум (REG-01) редактируется без помещения: роль и дом не спрашиваем.
        if (!registration.premises_id) state.mode = "lite";
        state.step = "language";
        return save(languageStepText(deps.templates));
      }
      for (const key of Object.keys(state)) delete state[key];
      if (parts[1]?.startsWith("invite_")) state.invite = parts[1].slice(7);
      else state.mode = "lite"; // /register — анкета-минимум без помещения и роли.
      state.step = "language";
      return save(languageStepText(deps.templates));
    }
    if (cmd === "/fix") return fixProfile(dialog);
    if (cmd === "/delete") return deleteProfile(dialog);
    // свободный текст без активного шага — полная справка, как раньше.
    if (!state.step || cmd === "/help") return help();
    switch (state.step) {
      case "language":
        if (!["ru", "kk"].includes(input.trim())) {
          return languageStepText(deps.templates);
        }
        state.language = input.trim();
        state.step = "name";
        return save(
          message(deps.templates, L, "registration.vashe_imya_i_familiya"),
        );
      case "name":
        if (!input.trim() || input.length > 300) {
          throw new ApiError("VALIDATION_FAILED");
        }
        state.full_name = input.trim();
        state.step = "phone";
        return save(message(deps.templates, L, "registration.telefon_7"));
      case "phone": {
        state.phone_e164 = normalizePhone(input);
        if (state.invite) {
          state.step = "consent";
          return save(
            confirmationText(
              L,
              message(
                deps.templates,
                L,
                "message.registration.invite_consent",
                { full_name: state.full_name, phone: state.phone_e164 },
              ),
              deps.templates,
              "message.registration.invite_consent",
            ),
          );
        }
        // Анкета-минимум (REG-01): после телефона сразу согласие — без дома,
        // типа, номера и роли; привязка помещения — отдельно через /add.
        if (state.mode === "lite") {
          const key = state.registration_id ? "message.registration.fix_confirm" : "message.registration.lite_consent";
          state.step = state.registration_id ? "confirm" : "consent";
          return save(confirmationText(
            L,
            message(deps.templates, L, key, { full_name: state.full_name, phone: state.phone_e164 }),
            deps.templates,
            key,
          ));
        }
        return save(await askBuilding(exec, state, L, deps.templates));
      }
      case "add_select":
        return selectLinkedPremises(dialog, input);
      case "building":
        return selectBuilding(dialog, input);
      case "kind":
        return selectKind(dialog, input);
      case "number":
        return selectNumber(dialog, input);
      case "role":
        return selectRole(dialog, input);
      case "fix_name": {
        const name = input.trim() === "." ? "" : input.trim();
        if (name.length > 300) throw new ApiError("VALIDATION_FAILED");
        if (!name) {
          const [reg] = await exec.query<Row>(
            "select draft from registration where id=$1 and telegram_user_id=$2",
            [state.registration_id, telegramId],
          );
          if (!reg) throw new ApiError("NOT_FOUND");
          state.full_name = jsonValue<Row>(reg.draft).full_name;
        } else state.full_name = name;
        state.step = "fix_phone";
        return save(
          message(
            deps.templates,
            L,
            "registration.telefon_7_ili_tochku_chtoby_ostavit_prezhniy",
          ),
        );
      }
      case "fix_phone": {
        if (input.trim() !== ".") state.phone_e164 = normalizePhone(input);
        else {
          const [reg] = await exec.query<Row>(
            "select draft from registration where id=$1 and telegram_user_id=$2",
            [state.registration_id, telegramId],
          );
          if (!reg) throw new ApiError("NOT_FOUND");
          state.phone_e164 = jsonValue<Row>(reg.draft).phone_e164;
        }
        state.step = "confirm";
        return save(
          confirmationText(
            L,
            message(deps.templates, L, "message.registration.fix_confirm", {
              full_name: state.full_name,
              phone: state.phone_e164,
            }),
            deps.templates,
            "message.registration.fix_confirm",
          ),
        );
      }
      case "confirm":
      case "consent": {
        // Диалоги, начатые до обновления, могли сохранить шаг consent для привязки или исправления.
        const requiresConsent = state.step === "consent" && !state.registration_id &&
          !(actor && state.premises_id);
        if (!["да", "иә"].includes(input.trim().toLowerCase())) {
          const key = requiresConsent ? "message.registration.consent_retry" : "message.registration.confirm_retry";
          return confirmationText(L, message(deps.templates, L, key), deps.templates, key);
        }
        if (requiresConsent) state.consent = true;
        if (state.invite) {
          let accepted: Row;
          try {
            accepted = await acceptInviteForNewTelegram(
              d,
              telegramId,
              String(state.invite),
              state,
            );
          } catch (error) {
            if (
              error instanceof ApiError &&
              (error.code === "INVALID_TRANSITION" || error.code === "NOT_FOUND")
            ) {
              return save(
                message(
                  deps.templates,
                  L,
                  "message.registration.invite_invalid",
                ),
              );
            }
            throw error;
          }
          for (const key of Object.keys(state)) delete state[key];
          return save({
            text: message(
              deps.templates,
              L,
              accepted.source === "cabinet" ? "message.registration.cabinet_invite_done" : "message.registration.invite_done",
            ),
            buttons: [[
              btn(
                messageButton(
                  deps.templates,
                  L,
                  "message.registration.invite_done",
                  "status",
                ),
                "/status",
              ),
            ]],
          });
        }
        const submitted = await submitRegistration(d, actor, state, telegramId);
        const submittedKey = submitted?.confirmed_draft ? "message.registration.correction_submitted" : "message.registration.submitted";
        for (const key of Object.keys(state)) delete state[key];
        return save({
          text: message(
            deps.templates,
            L,
            submittedKey,
          ),
          buttons: [[
            btn(
              messageButton(
                deps.templates,
                L,
                submittedKey,
                "status",
              ),
              "/status",
            ),
          ]],
        });
      }
      case "reason_prompt":
        return finishAccessDecision(dialog, input);
    }
    return save(help());
  });
}

/** Вопрос о языке анкеты: единственная сдвоенная реплика — язык ещё не выбран. */
function languageStepText(store?: TemplateStore): BotReply {
  return {
    text: message(store, "ru", "registration.language_prompt"),
    buttons: [[
      btn(
        messageButton(store, "ru", "registration.language_prompt", "ru"),
        "ru",
      ),
      btn(
        messageButton(store, "ru", "registration.language_prompt", "kk"),
        "kk",
      ),
    ]],
  };
}
