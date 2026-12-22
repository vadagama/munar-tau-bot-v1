import { message, messageButton } from "../templates/message.ts";
import type { TemplateStore } from "../templates/store.ts";
import { formatPremisesAddress, label, roleLabels, stateLabels } from "../locales/registry.ts";
import { jsonValue, type Row } from "../domains/registry/validation.ts";
import { type BotReply, btn } from "./keyboard.ts";
import { esc, type Lang } from "./text.ts";

/**
 * Роль из слова жителя («арендатор», «проживающий», «жилец») или слага;
 * английские слаги сохранены для совместимости.
 */
const ROLE_WORDS: Record<string, string> = {
  "арендатор": "tenant",
  "жалға алушы": "tenant",
  "жилец": "resident",
  "проживающий": "resident",
  "тұрғын": "resident",
  "родственник": "other",
  "туыс": "other",
  "другое": "other",
  "басқа": "other",
  tenant: "tenant",
  resident: "resident",
  other: "other",
};
export function roleFromWord(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return ROLE_WORDS[value.trim().toLowerCase()];
}

/** Адрес помещения: «Дом 107-1, Квартира 5»; без помещения — «помещение не указано». */
export function premisesAddress(r: Row, L: Lang, store?: TemplateStore): string {
  if (!r.premises_id) {
    return esc(message(store, L, "registration.pomeschenie_ne_ukazano"));
  }
  return esc(formatPremisesAddress(r.name ?? r.code ?? "—", r.kind, r.number ?? "—", L));
}

/** Строка анкеты: состояние, анкетные данные, помещение, роль, причина. */
export function registrationLine(r: Row, L: Lang, store?: TemplateStore): string {
  const draft = r.draft ? jsonValue<Row>(r.draft) : {};
  // Анкета-минимум (REG-01) без помещения и роли — только имя и состояние.
  const place = premisesAddress(r, L, store);
  return `<b>${esc(label(stateLabels, r.state, L))}</b>: ${
    esc(draft.full_name ?? "—")
  }, ${place}${
    r.role ? `, ${esc(label(roleLabels, r.role, L))}` : ""
  }${
    r.decided_reason ? ` — ${esc(String(r.decided_reason))}` : ""
  }${r.confirmed_draft ? `\n${esc(message(store, L, "registration.previous_access_retained"))}` : ""}`;
}

export function registrationLines(rows: Row[], L: Lang, store?: TemplateStore): string[] {
  return rows.map((r) => registrationLine(r, L, store));
}

/** Заглушка без профиля: приглашение к регистрации кнопкой мастера. */
export function registerPrompt(store?: TemplateStore, L: Lang = "ru"): BotReply {
  return {
    text: message(store, L, "registration.snachala_registratsiya_register"),
    buttons: [[
      btn(
        messageButton(
          store,
          L,
          "registration.snachala_registratsiya_register",
          "register",
        ),
        "/register",
      ),
    ]],
  };
}

/** Сводка и кнопка отправки с текстовым эквивалентом. */
export function confirmationText(
  lang: Lang,
  text: string,
  store: TemplateStore | undefined,
  key: string,
): BotReply {
  return {
    text,
    buttons: [[
      btn(
        messageButton(store, lang, key, "confirm"),
        lang === "kk" ? "иә" : "да",
      ),
      btn(messageButton(store, lang, key, "cancel"), "/cancel"),
    ]],
  };
}
