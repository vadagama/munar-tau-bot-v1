import { message, messageButton, safeBlock } from "../templates/message.ts";
import { BotTemplateError } from "./bot-errors.ts";
import { sortAddressRows, label, roleLabels, stateLabels } from "../locales/registry.ts";
import { jsonValue, type Row } from "../domains/registry/validation.ts";
import type { Actor } from "../pdp/types.ts";
import type { DbExecutor } from "../db/client.ts";
import { ApiError } from "../errors/api.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import {
  manageRegistration,
  withdrawUnconfirmedRegistration,
} from "../domains/registrations/management.ts";
import { type BotReply, btn, type InlineButton } from "./keyboard.ts";
import { esc, fmtDate, type Lang, numbered, resolveRef } from "./text.ts";
import type { RegistrationDialog } from "./registration-dialog.ts";
import { premisesAddress, registrationLine, registerPrompt } from "./registration-text.ts";

// Строка истории/статуса основной анкеты: решение по профилю — статус и имя,
// без помещений (привязки помещений — отдельные анкеты, в историю не входят).
function profileStatusLine(r: Row, L: Lang): string {
  const draft = r.draft ? jsonValue<Row>(r.draft) : {};
  return `<b>${esc(label(stateLabels, r.state, L))}</b>: ${esc(draft.full_name ?? "—")}${
    r.role ? `, ${esc(label(roleLabels, r.role, L))}` : ""
  }${
    r.decided_reason ? ` — ${esc(String(r.decided_reason))}` : ""
  }`;
}

// Актуальный статус подтверждённой регистрации: имя, дата и подтверждённые
// помещения из связей (или факт их отсутствия). Используется в /status и
// guard /register; register — вариант с финальной строкой про повторную регистрацию.
export async function registeredStatus(
  exec: DbExecutor,
  deps: RegistryDeps,
  L: Lang,
  main: Row,
  opts: { register?: boolean; actor?: Actor | null },
): Promise<{ text: string; key: string }> {
  const confirmed = main.confirmed_draft ?? main.draft
    ? jsonValue<Row>(main.confirmed_draft ?? main.draft)
    : {};
  const personId = main.person_id ?? opts.actor?.person.id ?? null;
  const connections = personId
    ? await exec.query<Row>(
      "select c.premises_id,p.kind,p.number,b.code,b.name from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id where c.person_id=$1 and c.status='active' order by b.code,p.number",
      [personId],
    )
    : [];
  const vars: Record<string, unknown> = {
    full_name: confirmed.full_name ?? opts.actor?.person.fullName ?? "—",
    registered_at: fmtDate(main.created_at),
  };
  if (connections.length) {
    vars.premises = safeBlock(
      sortAddressRows(connections, "code", "number").map((c) => `- ${premisesAddress(c, L, deps.templates)}`).join("\n"),
    );
  }
  const key = connections.length
    ? opts.register
      ? "message.registration.already_registered_premises"
      : "message.registration.status_registered"
    : opts.register
    ? "message.registration.already_registered_without_premises"
    : "message.registration.status_registered_empty";
  return { text: message(deps.templates, L, key, vars), key };
}

export async function showStatus(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, telegramId, state, L, save } = dialog;
  const rows = await exec.query<Row>(
    `select r.id,r.state,r.confirmed_draft,r.decided_reason,r.decided_at,r.created_at,r.draft,r.role,r.person_id,r.premises_id,p.kind,p.number,b.code,b.name
        from registration r left join premises p on p.id=r.premises_id left join building_with_address b on b.id=p.building_id
        where (r.telegram_user_id=$1 or r.person_id=$2) and r.superseded_by is null order by r.created_at desc limit 20`,
    [telegramId, actor?.person.id ?? null],
  );
  if (!rows.length) {
    return message(deps.templates, L, "registration.anket_poka_net");
  }
  // Актуальная анкета — основная (без помещения); привязки помещений —
  // отдельные анкеты и статус профиля не подменяют.
  const main = rows.find((r) => !r.premises_id) ?? rows[0]!;
  state.status_options = [
    String(main.id),
    ...rows.map((r) => String(r.id)).filter((id) => id !== String(main.id)),
  ];
  // Операции адресованы актуальной анкете: исправление —
  // одна кнопка, дубли на исторические записи не выдаются; /edit проверит.
  const editable = new Set([
    "pending_review",
    "need_clarification",
    "rejected",
    "approved",
  ]);
  const buttons: InlineButton[][] = editable.has(String(main.state))
    ? [[
      btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.status",
          "edit",
        ),
        "/edit 1",
      ),
    ]]
    : [];
  if (rows.some(r => r.state !== "withdrawn")) buttons.push([
    btn(messageButton(deps.templates, L, "message.registration.status", "delete"), "/delete"),
  ]);
  // История — только профильные решения по основным анкетам: дата решения
  // (или подачи), статус и имя. Привязки/отвязки помещений в историю не входят.
  const history = rows
    .filter((r) => !r.premises_id && r.id !== main.id)
    .reverse()
    .map((r) => `${esc(fmtDate(r.decided_at ?? r.created_at))} — ${profileStatusLine(r, L)}`);
  const status = main.state === "approved" && !main.premises_id
    ? (await registeredStatus(exec, deps, L, main, { actor })).text
    : message(deps.templates, L, "message.registration.status", {
      registrations: safeBlock(
        main.premises_id
          ? registrationLine(main, L, deps.templates)
          : profileStatusLine(main, L),
      ),
    });
  return save({
    text: history.length
      ? `${status}\n\n${message(deps.templates, L, "message.registration.status_history", {
            registrations: safeBlock(history.join("\n")),
          })}`
      : status,
    ...(buttons.length ? { buttons } : {}),
  });
}

export async function listObjects(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, L, save } = dialog;
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  const linked = await exec.query<Row>(
    // Показываем только подтверждённые связи: прекращённые (REG-08a) и
    // неподтверждённые (анкета ещё в работе) в списке жителя не участвуют.
    "select c.id,c.premises_id,c.role,c.status,p.kind,p.number,b.code,b.name from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id where c.person_id=$1 and c.status='active'",
    [actor.person.id],
  );
  const rows = sortAddressRows(linked, "code", "kind", "number");
  if (!rows.length) {
    // Пустой список — сразу путь добавления помещения отдельной анкетой.
    return save({
      text: message(
        deps.templates,
        L,
        "registration.podtverzhdennyh_obektov_net",
      ),
      buttons: [
        [
          btn(
            messageButton(
              deps.templates,
              L,
              "registration.podtverzhdennyh_obektov_net",
              "add",
            ),
            "/add",
          ),
        ],
      ],
    });
  }
  return save({
    text: message(deps.templates, L, "message.registration.objects", {
      premises: safeBlock(
        numbered(
          rows.map((r) =>
            `${premisesAddress(r, L)} — ${esc(label(roleLabels, r.role, L))}, ${
                  esc(label(stateLabels, r.status, L))
                }`
          ),
        ),
      ),
    }),
    buttons: [
      [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.objects",
            "invite",
          ),
          "/invite",
        ),
      ],
      // Добавление ещё одного помещения — отдельной анкетой /add.
      [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.objects",
            "add",
          ),
          "/add",
        ),
      ],
    ],
  });
}

export async function fixProfile(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, telegramId, state, L, save, parts } = dialog;
  // Простое исправление анкеты после уточнения: бот сам находит редактируемую
  // анкету и переспрашивает только имя и телефон; помещение, роль и язык
  // сохраняются из анкеты. Номер резолвится по свежему запросу — ничего
  // в состоянии не хранится (иначе воспроизводится баг /edit).
  const rows = await exec.query<Row>(
    `select id,state,decided_reason,draft,premises_id,role,version from registration
        where telegram_user_id=$1 and is_test=$2 and superseded_by is null and state in ('need_clarification','rejected','pending_review','approved') and (total_due_at is null or state='approved')
        order by case state when 'need_clarification' then 0 when 'rejected' then 1 else 2 end, updated_at desc`,
    [telegramId, actor?.person.isTest ?? false],
  );
  if (!rows.length) {
    return {
      text: message(
        deps.templates,
        L,
        "registration.anket_dlya_ispravleniya_net_utochneniy_i_otkazov",
      ),
      buttons: [[
        btn(
          messageButton(
            deps.templates,
            L,
            "registration.anket_dlya_ispravleniya_net_utochneniy_i_otkazov",
            "register",
          ),
          "/register",
        ),
      ]],
    };
  }
  if (!parts[1] && rows.length > 1) {
    return save({
      text: message(deps.templates, L, "message.registration.fix_select", {
        registrations: safeBlock(
          numbered(
            rows.map((r) =>
              `<b>${esc(label(stateLabels, r.state, L))}</b>${
                    r.decided_reason
                      ? ` — ${esc(String(r.decided_reason))}`
                      : ""
                  }`
            ),
          ),
        ),
      }),
      // Запрос /fix уже отфильтровал редактируемые состояния — кнопка у каждой строки.
      buttons: rows.map((r, i) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.fix_select",
            "fix",
            { index: i + 1 },
          ),
          `/fix ${i + 1}`,
        ),
      ]),
    });
  }
  const id = parts[1]
    ? resolveRef(parts[1], [rows.map((r) => String(r.id))])
    : String(rows[0]!.id);
  if (!id) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(
        deps.templates,
        L,
        "registration.ne_ponyal_ssylku_ukazhite_nomer_iz_spiska",
      ),
    );
  }
  const reg = rows.find((r) => String(r.id) === id)!;
  const draft = jsonValue<Row>(reg.draft);
  for (const key of Object.keys(state)) delete state[key];
  state.registration_id = String(reg.id);
  state.expected_version = reg.version;
  state.language = ["ru", "kk"].includes(String(draft.language))
    ? String(draft.language)
    : "ru";
  // Анкета-минимум (REG-01) хранится без помещения: String(null) даёт "null"
  // и уводит повторную подачу в поиск несуществующего помещения.
  if (reg.premises_id) state.premises_id = String(reg.premises_id);
  if (reg.role) state.role = String(reg.role);
  state.step = "fix_name";
  return save(
    message(
      deps.templates,
      L,
      reg.decided_reason
        ? "message.registration.fix_name_reason"
        : "registration.vvedite_imya_i_familiyu_ili_tochku_chtoby",
      { reason: reg.decided_reason },
    ),
  );
}

export async function deleteProfile(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, telegramId, state, L, save, parts } = dialog;
  if (parts[1] !== "confirm") {
    const [row] = await exec.query<Row>(
      "select id,version from registration where telegram_user_id=$1 and superseded_by is null and state<>'withdrawn' order by (premises_id is null) desc,created_at desc limit 1", [telegramId],
    );
    if (!row) return save(message(deps.templates, L, "registration.anket_poka_net"));
    state.delete_id = row.id;
    state.delete_version = row.version;
    state.delete_key = crypto.randomUUID();
    return save({
      text: message(deps.templates, L, "registration.delete_confirm"),
      buttons: [[btn(messageButton(deps.templates, L, "registration.delete_confirm", "confirm"), "/delete confirm"),
        btn(messageButton(deps.templates, L, "registration.delete_confirm", "cancel"), "/cancel")]],
    });
  }
  if (!state.delete_id || !state.delete_key) throw new ApiError("INVALID_TRANSITION");
  if (actor) await manageRegistration(deps, actor, String(state.delete_id), {
    operation: "delete", expected_version: state.delete_version,
    reason: message(deps.templates, L, "registration.delete_own_reason"),
  }, state.delete_key);
  else await withdrawUnconfirmedRegistration(deps, telegramId, String(state.delete_id), Number(state.delete_version));
  for (const key of Object.keys(state)) delete state[key];
  return save(message(deps.templates, L, "registration.deleted"));
}
