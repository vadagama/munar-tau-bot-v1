import { message, messageButton, safeBlock } from "../templates/message.ts";
import { BotTemplateError } from "./bot-errors.ts";
import {
  buildingLabels,
  sortAddressRows,
  formatBuildingAddress,
  label,
  premiseLabels,
  roleLabels,
} from "../locales/registry.ts";
import { ApiError } from "../errors/api.ts";
import type { Row } from "../domains/registry/validation.ts";
import { bindResident, createInvite } from "../domains/registrations/service.ts";
import { type BotReply, btn, copyBtn } from "./keyboard.ts";
import { esc, fmtDate, numbered, residentDeepLink, resolveRef } from "./text.ts";
import type { RegistrationDialog } from "./registration-dialog.ts";
import { roleFromWord, premisesAddress, registerPrompt } from "./registration-text.ts";

export async function inviteResident(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, actor, L, save } = dialog;
  // ADR-020: приглашение — одно нажатие: Deep Link без выбора помещения.
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  try {
    const invite = await createInvite(deps, actor);
    const link = residentDeepLink(
      `invite_${invite.token}`,
      deps.residentBotUsername,
    );
    return save({
      text: message(deps.templates, L, "message.registration.invite", {
        invite_link: safeBlock(`<a href="${esc(link)}">${esc(link)}</a>`),
        expires_at: fmtDate(invite.expires_at),
      }),
      buttons: [[copyBtn(
        messageButton(deps.templates, L, "message.registration.invite", "copy"),
        link,
      )]],
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === "FORBIDDEN") {
      return save(
        message(deps.templates, L, "message.registration.owner_only"),
      );
    }
    throw error;
  }
}

export async function bindInvitedResident(dialog: RegistrationDialog): Promise<BotReply> {
  const { deps, exec, actor, state, L, save, parts } = dialog;
  // ADR-020: привязка приглашённого жильца — человек → помещение → роль.
  if (!actor) {
    return save(registerPrompt(deps.templates, L));
  }
  if (!parts[1]) {
    const persons = await exec.query<Row>(
      `select n.id, n.full_name from invite i
          join profile pr on pr.id = i.used_by_profile and pr.archived_at is null
          join person n on n.id = pr.person_id
          where i.created_by = $1 and i.source = 'owner' and i.status = 'used' and i.premises_id is null
          and n.status = 'active' and n.is_test = $2 and n.id <> $1
          and exists (
            select 1 from connection o join premises p on p.id=o.premises_id
            where o.person_id = $1 and o.role = 'owner' and o.status = 'active'
              and p.is_test=$2 and p.status='active' and not exists (
                select 1 from connection c where c.premises_id=o.premises_id
                  and c.person_id=n.id and c.status='active'
              )
          )
          group by n.id, n.full_name order by n.full_name`,
      [actor.person.id, actor.person.isTest],
    );
    if (!persons.length) {
      return save({
        text: message(
          deps.templates,
          L,
          "message.registration.bind_empty",
        ),
        buttons: [[
          btn(
            messageButton(
              deps.templates,
              L,
              "message.registration.bind_empty",
              "invite",
            ),
            "/invite",
          ),
        ]],
      });
    }
    state.bind_options = persons.map((p) => String(p.id));
    return save({
      text: message(deps.templates, L, "message.registration.bind_select", {
        persons: safeBlock(
          numbered(persons.map((p) => esc(String(p.full_name)))),
        ),
      }),
      buttons: persons.map((p, i) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.bind_select",
            "person",
            { label: String(p.full_name) },
          ),
          `/bind ${i + 1}`,
        ),
      ]),
    });
  }
  const personId = resolveRef(parts[1], [state.bind_options as string[]]);
  if (!personId) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(
        deps.templates,
        L,
        "registration.ne_ponyal_ssylku_otkroyte_spisok_i_ukazhite",
      ),
    );
  }
  if (!parts[2]) {
    // Помещения, где актор — действующий собственник (как в /objects).
    const owned = await exec.query<Row>(
      "select c.premises_id,p.kind,p.number,b.code,b.name from connection c join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id where c.person_id=$1 and c.role='owner' and c.status='active'",
      [actor.person.id],
    );
    const rows = sortAddressRows(owned, "code", "kind", "number");
    if (!rows.length) {
      return save(
        message(deps.templates, L, "message.registration.owner_only"),
      );
    }
    state.bind_options = [personId];
    state.bind_premises = rows.map((r) => String(r.premises_id));
    const [person] = await exec.query<Row>(
      "select full_name from person where id=$1",
      [personId],
    );
    return save({
      text: message(
        deps.templates,
        L,
        "message.registration.bind_premises",
        {
          full_name: String(person?.full_name ?? "—"),
          premises: safeBlock(
            numbered(
              rows.map((r) => premisesAddress(r, L)),
            ),
          ),
        },
      ),
      buttons: rows.map((r, i) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.bind_premises",
            "premise",
            {
              code: formatBuildingAddress(r.name ?? r.code),
              kind: label(premiseLabels, r.kind, L, L === "kk" ? "үй-жай" : "помещение").toLowerCase(),
              number: r.number,
            },
          ),
          `/bind ${parts[1]} ${i + 1}`,
        ),
      ]),
    });
  }
  const premisesId = resolveRef(parts[2], [
    state.bind_premises as string[],
  ]);
  if (!premisesId) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(
        deps.templates,
        L,
        "registration.ne_ponyal_ssylku_otkroyte_spisok_i_ukazhite",
      ),
    );
  }
  if (!parts[3]) {
    const [person] = await exec.query<Row>(
      "select full_name from person where id=$1",
      [personId],
    );
    return save({
      text: message(deps.templates, L, "message.registration.bind_role", {
        full_name: String(person?.full_name ?? "—"),
      }),
      buttons: ["tenant", "resident", "other"].map((role) => [
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.bind_role",
            "role",
            { label: label(roleLabels, role, L) },
          ),
          `/bind ${parts[1]} ${parts[2]} ${role}`,
        ),
      ]),
    });
  }
  const role = roleFromWord(parts[3]);
  if (!role) {
    throw new BotTemplateError(
      "VALIDATION_FAILED",
      message(
        deps.templates,
        L,
        "registration.ukazhite_rol_arendator_prozhivayuschiy_ili_drugoe",
      ),
    );
  }
  state.bind_options = [personId];
  state.bind_premises = [premisesId];
  try {
    const connection = await bindResident(deps, actor, {
      person_id: personId,
      premises_id: premisesId,
      role,
    });
    const [info] = await exec.query<Row>(
      "select n.full_name,p.kind,p.number,b.code,b.name from connection c join person n on n.id=c.person_id join premises p on p.id=c.premises_id join building_with_address b on b.id=p.building_id where c.id=$1",
      [String(connection.id)],
    );
    for (const key of Object.keys(state)) delete state[key];
    return save({
      text: message(deps.templates, L, "message.registration.bind_done", {
        full_name: String(info?.full_name ?? "—"),
        building: label(buildingLabels, "house", L, "Дом"),
        code: formatBuildingAddress(info?.name ?? info?.code ?? "—"),
        kind: label(premiseLabels, String(info?.kind ?? "apartment"), L),
        number: info?.number ?? "—",
        role: label(roleLabels, role, L),
      }),
      buttons: [[
        btn(
          messageButton(
            deps.templates,
            L,
            "message.registration.bind_done",
            "accesses",
          ),
          "/accesses",
        ),
      ]],
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "INVALID_TRANSITION") {
        return save({
          text: message(
            deps.templates,
            L,
            "message.registration.bind_already",
          ),
          buttons: [[
            btn(
              messageButton(
                deps.templates,
                L,
                "message.registration.bind_already",
                "accesses",
              ),
              "/accesses",
            ),
          ]],
        });
      }
      if (
        error.code === "NOT_FOUND" || error.code === "FORBIDDEN"
      ) {
        return save({
          text: message(
            deps.templates,
            L,
            "message.registration.bind_stale",
          ),
          buttons: [[
            btn(
              messageButton(
                deps.templates,
                L,
                "message.registration.bind_stale",
                "bind",
              ),
              "/bind",
            ),
          ]],
        });
      }
    }
    throw error;
  }
}
