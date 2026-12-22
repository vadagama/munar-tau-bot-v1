import { buildingHints, premiseHints } from "./building-hints.ts";
import { message, messageButton, safeBlock } from "../templates/message.ts";
import { BotTemplateError } from "./bot-errors.ts";
import type { TemplateStore } from "../templates/store.ts";
import {
  buildingLabels,
  sortAddressRows,
  formatBuildingAddress,
  label,
  premiseLabels,
  roleLabels,
} from "../locales/registry.ts";
import type { DbExecutor } from "../db/client.ts";
import { ApiError } from "../errors/api.ts";
import type { Row } from "../domains/registry/validation.ts";
import { type BotReply, btn } from "./keyboard.ts";
import { findBuilding, esc, type Lang, numbered, resolveRef } from "./text.ts";
import type { RegistrationDialog } from "./registration-dialog.ts";
import { roleFromWord, premisesAddress, registerPrompt, confirmationText } from "./registration-text.ts";

/** Типы помещений анкеты: номера строк равны callback-данным кнопок. */
const KIND_OPTIONS = ["apartment", "commercial", "parking_slot", "storage"];
const ROLE_OPTIONS = ["owner", "tenant", "resident", "other"];
const KIND_TEXT = (lang: Lang) =>
  numbered(KIND_OPTIONS.map((kind) => label(premiseLabels, kind, lang)));
const ROLE_TEXT = (lang: Lang) =>
  numbered(ROLE_OPTIONS.map((role) => label(roleLabels, role, lang)));

/** При первом вводе — краткий вопрос; после ошибки — дома по очередям. */
export async function askBuilding(
  exec: DbExecutor,
  state: Row,
  L: Lang,
  store?: TemplateStore,
  houses?: Row[],
  botUsername?: string,
): Promise<BotReply> {
  if (state.step !== "building" || !state.house_choice_token) state.house_choice_token = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  state.step = "building";
  return {
    text: houses ? buildingHints(houses, L, String(state.house_choice_token), store, botUsername) : message(store, L, "message.registration.building"),
    buttons: [[btn(messageButton(store, L, "message.registration.building", "cancel"), "/cancel")]],
  };
}

export async function addPremises(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, state, L, save, parts } = dialog;
  for (const key of Object.keys(state)) delete state[key];
  if (!actor) {
    // Анкета-минимум (REG-01): сначала базовая регистрация, привязка
    // помещения доступна после одобрения анкеты.
    return save(registerPrompt(deps.templates, L));
  }
  // У зарегистрированного пользователя анкетные данные уже известны (REG-01):
  // язык — из профиля, имя и телефон — из карточки реестра. Персона всегда
  // есть: профиль создаётся вместе с карточкой при первой проверке анкеты.
  state.language = String(actor.profile.language);
  state.full_name = actor.person.fullName;
  const [person] = await exec.query<Row>(
    "select phone_e164 from person where id=$1",
    [actor.person.id],
  );
  if (person?.phone_e164) state.phone_e164 = String(person.phone_e164);
  if (parts[1] === "manual") {
    return save(await askBuilding(exec, state, L, deps.templates));
  }
  // Помещения, связанные с пользователем связями исходного реестра (IMP-12:
  // импорт не подтверждает доступ автоматически), без действующей связи
  // и без анкеты в работе — их и предлагаем списком.
  const rows = await exec.query<Row>(
    `select c.premises_id,c.role,p.kind,p.number,b.code,b.name
        from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id
        where c.person_id=$1 and c.status='pending' and p.status='active' and p.is_test=$2
        and not exists(select 1 from connection a where a.person_id=c.person_id and a.premises_id=c.premises_id and a.status='active')
        and not exists(select 1 from registration r where r.person_id=c.person_id and r.premises_id=c.premises_id and r.state in ('pending_review','need_clarification','approved','disputed'))
        order by b.code,p.number`,
    [actor.person.id, actor.person.isTest],
  );
  const seen = new Set<string>();
  const options = sortAddressRows(rows, "code", "number").filter((r) => {
    const id = String(r.premises_id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, 20);
  if (!options.length) {
    return save(await askBuilding(exec, state, L, deps.templates));
  }
  state.add_options = options.map((r) => String(r.premises_id));
  state.step = "add_select";
  return save({
    text: message(deps.templates, L, "message.registration.add_select", {
      premises: safeBlock(
        numbered(
          options.map((r) =>
            `${premisesAddress(r, L)} — ${esc(label(roleLabels, r.role, L))}`
          ),
        ),
      ),
    }),
    buttons: [
      ...options.map((
        r,
        i,
      ) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.add_select",
            "premise",
            {
              code: formatBuildingAddress(r.name ?? r.code),
              kind: label(premiseLabels, r.kind, L, L === "kk" ? "үй-жай" : "помещение").toLowerCase(),
              number: r.number,
            },
          ),
          String(i + 1),
        ),
      ]),
      [btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.add_select",
          "manual",
        ),
        "/add manual",
      )],
    ],
  });
}

export async function selectLinkedPremises(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, exec, actor, state, L, save } = dialog;
  const id = resolveRef(input.trim(), [state.add_options as string[]]);
  if (!id) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(
        deps.templates,
        L,
        "registration.vyberite_nomer_stroki_iz_spiska_add",
      ),
    );
  }
  // Роль и помещение берём заново: связи могли измениться между /add
  // и выбором номера. Роль связи сохраняется в анкете.
  const [conn] = await exec.query<Row>(
    `select c.role,p.kind,p.number,b.code,b.name from connection c
          join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id
          where c.person_id=$1 and c.premises_id=$2 and c.status='pending'`,
    [actor?.person.id ?? null, id],
  );
  if (!conn) {
    return save({
      text: message(
        deps.templates,
        L,
        "registration.svyaz_uzhe_obrabotana_otpravte_add_zanovo",
      ),
      buttons: [[
        btn(
          messageButton(
            deps.templates,
            L,
            "registration.svyaz_uzhe_obrabotana_otpravte_add_zanovo",
            "add",
          ),
          "/add",
        ),
      ]],
    });
  }
  state.premises_id = id;
  state.kind = String(conn.kind);
  state.role = String(conn.role);
  state.step = "confirm";
  return save(
    confirmationText(
      L,
      message(
        deps.templates,
        L,
        "message.registration.premises_confirm",
        {
          full_name: state.full_name,
          phone: state.phone_e164,
          building: label(buildingLabels, "house", L, "Дом"),
          kind: label(premiseLabels, state.kind, L),
          code: formatBuildingAddress(conn.name ?? conn.code),
          number: conn.number,
          role: label(roleLabels, state.role, L),
        },
      ),
      deps.templates,
      "message.registration.premises_confirm",
    ),
  );
}

export async function selectBuilding(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, exec, state, L, save } = dialog;
  // Номер дома текстом с автопроверкой (REG-11): «/», «-» и пробелы
  // равнозначны; при ошибке показываем дома по очередям.
  const buildings = await exec.query<Row>(`select id,code,construction_phase,name,
          (select name from construction_phase where id=building_with_address.construction_phase) as construction_phase_name
          from building_with_address order by construction_phase nulls last,code`);
  const selected = findBuilding(buildings, input);
  if (!selected) {
    return save(await askBuilding(exec, state, L, deps.templates, buildings, deps.residentBotUsername));
  }
  delete state.house_choice_token;
  state.building_id = selected.id;
  state.step = "kind";
  return save({
    text: message(deps.templates, L, "message.registration.kind", {
      kinds: safeBlock(KIND_TEXT(L)),
    }),
    buttons: KIND_OPTIONS.map((kind, i) => [
      btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.kind",
          "kind",
          { label: label(premiseLabels, kind, L) },
        ),
        String(i + 1),
      ),
    ]),
  });
}

export async function selectKind(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, state, L, save } = dialog;
  input = (KIND_OPTIONS[Number(input.trim()) - 1] ?? input) as string;
  if (!KIND_OPTIONS.includes(input.trim())) {
    return {
      text: message(deps.templates, L, "message.registration.kind", {
        kinds: safeBlock(KIND_TEXT(L)),
      }),
      buttons: KIND_OPTIONS.map((kind, i) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.kind",
            "kind",
            { label: label(premiseLabels, kind, L) },
          ),
          String(i + 1),
        ),
      ]),
    };
  }
  state.kind = input.trim();
  state.step = "number";
  return save(
    message(deps.templates, L, "registration.nomer_pomescheniya"),
  );
}

export async function selectNumber(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, exec, actor, state, L, save } = dialog;
  // Номер помещения текстом или кликом по deep-link (аналогично домам):
  // id::text=$4 резолвит uuid из ссылки тем же запросом; при ошибке
  // предлагаем кликабельные номера помещений выбранного типа в доме.
  const [premises] = await exec.query<Row>(
    "select id from premises where building_id=$1 and kind=$2 and status='active' and is_test=$3 and (number=$4 or id::text=$4)",
    [
      state.building_id,
      state.kind,
      actor?.person.isTest ?? false,
      input.trim(),
    ],
  );
  if (!premises) {
    const numbers = await exec.query<Row>(
      "select id,number from premises where building_id=$1 and kind=$2 and status='active' and is_test=$3 order by number",
      [state.building_id, state.kind, actor?.person.isTest ?? false],
    );
    if (numbers.length === 0) {
      return {
        text: message(
          deps.templates,
          L,
          "registration.pomeschenie_ne_naydeno_proverte_nomer_ili_obratites",
        ),
        buttons: [[
          btn(
            messageButton(
              deps.templates,
              L,
              "registration.pomeschenie_ne_naydeno_proverte_nomer_ili_obratites",
              "cancel",
            ),
            "/cancel",
          ),
        ]],
      };
    }
    // Токен связывает ссылки подсказки с текущим диалогом: чужая или
    // устаревшая ссылка после смены шага/токена становится неактивной.
    if (!state.premise_choice_token) {
      state.premise_choice_token = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    }
    return save({
      text: premiseHints(
        numbers,
        L,
        String(state.premise_choice_token),
        deps.templates,
        deps.residentBotUsername,
      ),
      buttons: [[
        btn(
          messageButton(deps.templates, L, "message.registration.premise_unknown", "cancel"),
          "/cancel",
        ),
      ]],
    });
  }
  delete state.premise_choice_token;
  state.premises_id = premises.id;
  state.step = "role";
  return save({
    text: message(deps.templates, L, "message.registration.role", {
      roles: safeBlock(ROLE_TEXT(L)),
    }),
    buttons: ROLE_OPTIONS.map((role, i) => [
      btn(
        messageButton(
          deps.templates,
          L,
          "message.registration.role",
          "role",
          { label: label(roleLabels, role, L) },
        ),
        String(i + 1),
      ),
    ]),
  });
}

export async function selectRole(dialog: RegistrationDialog, input: string): Promise<BotReply> {
  const { deps, exec, state, L, save } = dialog;
  // Полный адрес для проверки: дом и номер берём из БД, а не из
  // состояния — помещение могло быть переименовано между шагами.
  const [premises] = await exec.query<Row>(
    "select p.number,b.code,b.name from premises p join building_with_address b on b.id=p.building_id where p.id=$1 and p.status='active'",
    [state.premises_id],
  );
  if (!premises) throw new ApiError("NOT_FOUND");
  state.role = (ROLE_OPTIONS[Number(input.trim()) - 1] ??
    roleFromWord(input) ?? input.trim()) as string;
  state.step = "confirm";
  return save(
    confirmationText(
      L,
      message(deps.templates, L, "message.registration.premises_confirm", {
        full_name: state.full_name,
        phone: state.phone_e164,
        building: label(buildingLabels, "house", L, "Дом"),
        code: formatBuildingAddress(premises.name ?? premises.code),
        kind: label(premiseLabels, state.kind, L),
        number: premises.number,
        role: label(roleLabels, state.role, L),
      }),
      deps.templates,
      "message.registration.premises_confirm",
    ),
  );
}
