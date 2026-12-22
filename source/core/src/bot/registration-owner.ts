import {
  disputableConnection,
  disputeResidentConnection,
} from "../domains/registrations/connection-dispute.ts";
import { message, messageButton, safeBlock } from "../templates/message.ts";
import { BotTemplateError } from "./bot-errors.ts";
import type { TemplateStore } from "../templates/store.ts";
import { compareBuildingAddresses, label, premiseLabels } from "../locales/registry.ts";
import { jsonValue, type Row } from "../domains/registry/validation.ts";
import { ApiError } from "../errors/api.ts";
import { revokeInvite, reviewRegistration, revokeOwnConnection } from "../domains/registrations/service.ts";
import { type BotReply, btn, type InlineButton } from "./keyboard.ts";
import { esc, fmtDate, type Lang, numbered, resolveRef } from "./text.ts";
import type { RegistrationDialog } from "./registration-dialog.ts";
import { registerPrompt } from "./registration-text.ts";

export async function listAccesses(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, state, L, save, cmd } = dialog;
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  if (cmd === "/pending") {
    const rows = await exec.query<Row>(
      `select r.id,r.draft,p.kind,p.number,r.version from registration r join premises p on p.id=r.premises_id
          where r.review_stage='owner' and r.state in ('pending_review','need_clarification') and r.is_test=$2 and exists(select 1 from connection c where c.person_id=$1 and c.premises_id=r.premises_id and c.status='active' and c.role='owner')`,
      [actor.person.id, actor.person.isTest],
    );
    // Номер строки допустим только при ручном вводе по текущему списку.
    // Кнопка ссылается на конкретную показанную версию анкеты.
    delete state.pending_options;
    delete state.dispute_connection_options;
    if (state.step === "reason_prompt" && ["reject", "dispute"].includes(String(state.reason_action))) {
      delete state.step;
      delete state.reason_action;
      delete state.reason_id;
      delete state.reason_version;
    }
    const reviews = rows.map(r => ({ id: String(r.id), version: Number(r.version) }));
    state.pending_reviews = reviews;
    if (!rows.length) {
      return save(message(deps.templates, L, "registration.anket_na_podtverzhdenie_net"));
    }
    return save({
      text: message(deps.templates, L, "message.registration.pending", {
        registrations: safeBlock(numbered(rows.map((r) => {
          const draft = jsonValue<Row>(r.draft);
          return `<b>${esc(draft.full_name)}</b>, ${
                esc(draft.phone_e164)
              }; ${esc(label(premiseLabels, r.kind, L, "помещение"))} ${
                esc(r.number)
              }`;
        }))),
      }),
      // Решение по каждой анкете — кнопкой; отказ и спор спросят причину.
      buttons: reviews.map((r, i) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.pending",
            "approve",
            { index: i + 1 },
          ),
          `/approve ${r.id}:${r.version}`,
        ),
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.pending",
            "reject",
            { index: i + 1 },
          ),
          `/reject ${r.id}:${r.version}`,
        ),
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.pending",
            "dispute",
            { index: i + 1 },
          ),
          `/dispute ${r.id}:${r.version}`,
        ),
      ]),
    });
  }
  const rows = await exec.query<Row>(
    `select c.id,c.confirmed_by,n.full_name,p.kind,p.number,(${disputableConnection}) as can_dispute
        from connection c join premises p on p.id=c.premises_id join person n on n.id=c.person_id where c.role<>'owner' and c.status='active' and n.is_test=$2
        and p.is_test=$2 and p.status='active'
        and exists(select 1 from connection o where o.person_id=$1 and o.premises_id=c.premises_id and o.role='owner' and o.status='active')
        order by p.number,c.id`,
    [actor.person.id, actor.person.isTest],
  );
  const invites = await exec.query<Row>(
    // ADR-020: неиспользованные приглашения собственника — только новые
    // (без помещения); старый тип погашен миграцией.
    "select i.id,i.token,i.expires_at from invite i where i.created_by=$1 and i.source='owner' and i.status='active' and i.premises_id is null and i.expires_at>now() order by i.created_at",
    [actor.person.id],
  );
  if (!rows.length && !invites.length) {
    return message(deps.templates, L, "registration.vydannyh_dostupov_net");
  }
  rows.sort((a, b) => compareBuildingAddresses(String(a.number), String(b.number)));
  state.access_options = rows.map((r) => String(r.id));
  state.dispute_connection_options = rows.map(r => r.can_dispute ? String(r.id) : null);
  state.invite_options = invites.map((r) => String(r.id));
  const blocks: string[] = [];
  const buttons: InlineButton[][] = [];
  if (rows.length) {
    blocks.push(message(deps.templates, L, "message.registration.accesses", {
      accesses: safeBlock(
        numbered(
          rows.map((r) =>
            `<b>${esc(r.full_name)}</b>: ${
                  esc(label(premiseLabels, r.kind, L, "помещение"))
                } ${esc(r.number)}`
          ),
        ),
      ),
    }));
    // Прекратить доступ — кнопкой с именем жильца (спросит причину);
    // спор остаётся командой /dispute по номеру в списке.
    buttons.push(...rows.map((r, i) => [
      btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.accesses",
          "revoke",
          { full_name: r.full_name },
        ),
        `/revoke ${i + 1}`,
      ),
    ]));
  }
  if (invites.length) {
    blocks.push(
      message(deps.templates, L, "message.registration.accesses_invites", {
        invites: safeBlock(
          numbered(invites.map((r) => esc(fmtDate(r.expires_at)))),
        ),
      }),
    );
    buttons.push(...invites.map((r, i) => [
      btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.accesses_invites",
          "revokeinvite",
          { index: i + 1 },
        ),
        `/revokeinvite ${i + 1}`,
      ),
    ]));
  }
  return save({
    text: blocks.join("\n\n"),
    buttons,
  });
}

export async function decideAccess(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, actor, state, L, save, parts, cmd } = dialog;
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  if (!parts[1]) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(deps.templates, L, "registration.ukazhite_nomer_iz_spiska"),
    );
  }
  /** Ссылка на объект: номер строки последнего списка или UUID. */
  const ref = (groups: (string[] | undefined)[]): string => {
    const id = resolveRef(parts[1], groups);
    if (!id) {
      throw new BotTemplateError(
        "VALIDATION_FAILED",
        message(
          deps.templates,
          L,
          "registration.ne_ponyal_ssylku_otkroyte_spisok_i_ukazhite",
        ),
      );
    }
    return id;
  };
  if (cmd === "/revokeinvite") {
    // ADR-020: отзыв неиспользованной ссылки — без причины.
    const target = ref([state.invite_options as string[]]);
    await revokeInvite(deps, actor, target);
    for (const key of Object.keys(state)) delete state[key];
    return save(
      message(deps.templates, L, "message.registration.invite_revoked"),
    );
  }
  if (cmd === "/revoke") {
    const reason = parts.slice(2).join(" ");
    const target = ref([state.access_options as string[]]);
    if (!reason) {
      state.reason_action = "revoke";
      state.reason_id = target;
      state.step = "reason_prompt";
      return save(reasonPromptText(deps.templates, L));
    }
    await revokeOwnConnection(deps, actor, target, reason);
    return save(
      message(deps.templates, L, "registration.svyaz_prekraschena"),
    );
  }
  const decision = cmd === "/approve"
    ? "approve"
    : cmd === "/reject"
    ? "reject"
    : "dispute";
  const reason = parts.slice(2).join(" ");
  const connectionOptions = state.dispute_connection_options as (string | null)[] | undefined;
  const connectionTarget = decision === "dispute" && connectionOptions
    ? connectionOptions.find(id => id === parts[1]) ?? connectionOptions[Number(parts[1]) - 1]
    : null;
  if (connectionTarget) {
    if (!reason) {
      state.reason_action = "connection_dispute";
      state.reason_id = connectionTarget;
      state.step = "reason_prompt";
      return save(reasonPromptText(deps.templates, L));
    }
    await disputeResidentConnection(deps, actor, connectionTarget, reason);
    return save(message(deps.templates, L, "registration.reshenie_sohraneno"));
  }
  const reviews = (state.pending_reviews ?? []) as { id: string; version: number }[];
  const reference = parts[1];
  const manualId = reference.includes(":") ? null : resolveRef(reference, [reviews.map(r => r.id)]);
  const target = reviews.find(r => r.id === manualId || `${r.id}:${r.version}` === reference);
  if (!target || !Number.isSafeInteger(target.version)) throw new ApiError("CONCURRENT_MODIFICATION");
  if (decision !== "approve" && !reason) {
    // Отказ и спор требуют основания: номер резолвим сразу, а следующее
    // сообщение собственника станет причиной решения (как в /edit —
    // резолв до очистки состояния).
    state.reason_action = decision;
    state.reason_id = target.id;
    state.reason_version = target.version;
    state.step = "reason_prompt";
    return save(reasonPromptText(deps.templates, L));
  }
  await reviewRegistration(
    deps,
    actor,
    target.id,
    decision,
    {
      expected_version: target.version,
      reason: reason ||
        message(deps.templates, L, "registration.reshenie_sobstvennika"),
    },
    true,
  );
  return save(
    message(deps.templates, L, "registration.reshenie_sohraneno"),
  );
}

export async function finishAccessDecision(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, actor, state, L, save } = dialog;
  // Причина решения: следующее после вопроса сообщение — основание.
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  const reason = input.trim();
  if (!reason) return reasonPromptText(deps.templates, L);
  const action = String(state.reason_action ?? "");
  const target = String(state.reason_id ?? "");
  const version = state.reason_version;
  if (!target) throw new ApiError("NOT_FOUND");
  for (const key of Object.keys(state)) delete state[key];
  if (action === "revoke") {
    await revokeOwnConnection(deps, actor, target, reason);
  } else if (action === "connection_dispute") {
    await disputeResidentConnection(deps, actor, target, reason);
  } else {
    // Незавершённые диалоги до введения версии нельзя подтвердить вслепую.
    if (!Number.isSafeInteger(version)) throw new ApiError("CONCURRENT_MODIFICATION");
    await reviewRegistration(
      deps,
      actor,
      target,
      action === "dispute" ? "dispute" : "reject",
      { reason, expected_version: version },
      true,
    );
  }
  return save(
    message(
      deps.templates,
      L,
      action === "revoke"
        ? "registration.svyaz_prekraschena"
        : "registration.reshenie_sohraneno",
    ),
  );
}

/** Вопрос о причине решения: ответ — следующим сообщением, отмена — /cancel. */
function reasonPromptText(store?: TemplateStore, L: Lang = "ru"): BotReply {
  return {
    text: message(store, L, "message.registration.reason_prompt"),
    buttons: [[
      btn(
        messageButton(store, L, "message.registration.reason_prompt", "cancel"),
        "/cancel",
      ),
    ]],
  };
}
