import { ApiError } from "../errors/api.ts";
import type { Actor } from "../pdp/types.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import type { Row } from "../domains/registry/validation.ts";
import { answerPoll, getPoll } from "../domains/polls/service.ts";
import { listPolls } from "../domains/polls/list.ts";
import { getPollResults } from "../domains/polls/transitions.ts";
import { actorForTelegram } from "./registration.ts";
import { loadDialog, saveDialog } from "./dialog.ts";
import { btn, type BotReply, type InlineButton } from "./keyboard.ts";
import { esc, fmtDate } from "./text.ts";
import { message, messageButton, safeBlock } from "../templates/message.ts";
import { pollOptionRows } from "./poll-keyboard.ts";

export const POLL_COMMANDS = ["/polls", "/poll", "/po", "/pc", "/pv"];
const nonce = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

/** Личная форма привязана к каналу, персоне, сеансу, карточке и версии ответа. */
export async function pollStep(deps: RegistryDeps, telegram: string, input: string, providedActor?: Actor): Promise<BotReply> {
  const actor = providedActor ?? await actorForTelegram(deps, telegram);
  if (!actor) throw new ApiError("FORBIDDEN");
  const bot = deps.bot ?? "resident", lang = actor.profile.language;
  const state = await loadDialog(deps.db, telegram, bot, actor.profile.id, actor.emulation?.sessionId ?? null, "polls");
  const text = (key: string, vars: Row = {}) => message(deps.templates, lang, `polls.${key}`, vars);
  const button = (key: string, data: string, vars: Row = {}) => btn(messageButton(deps.templates, lang, "polls.controls", key, vars), data);
  const save = () => saveDialog(deps.db, telegram, bot, state);
  const confirmSavedAnswer = async (pollId: string): Promise<BotReply> => {
    // Повторное чтение проверяет доступ и включение ответа после записи или replay.
    const card = await getPoll(deps, actor, pollId);
    const answer = card.own_answer;
    if (!answer?.included || !card.can_answer) return pollStep(deps, telegram, `/poll ${pollId}`, actor);
    delete state.poll_token;
    delete state.poll_choice_index;
    await save();
    const choice = card.options.find(option => option.key === answer.option_key)?.label ?? "—";
    return {
      text: text("answer_saved", { question: card.question, choice }),
      buttons: [[button("change_answer", `/poll ${pollId}`)]],
      pollAnswer: { pollId, version: answer.version },
    };
  };
  const preview = async (pollId: string, index: number, label: string) => {
    state.poll_choice_index = index;
    await save();
    return { text: text("preview", { choice: label }), buttons: [
      [button("confirm", `/pc ${state.poll_token} ${index}`)], [button("back", `/poll ${pollId}`)],
    ] };
  };
  const [command, id, indexText] = input.trim().split(/\s+/);
  if (command === "/start" && id?.startsWith("poll_")) return pollStep(deps, telegram, `/poll ${id.slice(5)}`, actor);
  if (command === "/polls") {
    for (const key of Object.keys(state)) if (key !== "scenario") delete state[key];
    await save();
    const offset = Number(id ?? 0);
    const result = await listPolls(deps, actor, { offset, limit: 10 });
    const paging: InlineButton[] = [];
    if (offset) paging.push(button("prev", `/polls ${Math.max(0, offset - 10)}`));
    if (result.has_more) paging.push(button("next", `/polls ${offset + 10}`));
    return { text: text(result.items.length ? "list" : "empty"), buttons: [
      ...result.items.map(p => [button("open", `/poll ${p.id}`, { question: p.question })]),
      ...(paging.length ? [paging] : []),
    ] };
  }
  if (command === "/pc" || command === "/po") {
    if (bot !== "resident") throw new ApiError("FORBIDDEN");
    if (!id || id !== state.poll_token || !state.poll_id) throw new ApiError("CONCURRENT_MODIFICATION");
    const card = await getPoll(deps, actor, String(state.poll_id));
    if (card.state !== "open" || card.deadline_passed) {
      return pollStep(deps, telegram, `/poll ${card.id}`, actor);
    }
    if (!card.can_answer) throw new ApiError("NOT_FOUND");
    if (card.version !== state.poll_version || (card.own_answer?.version ?? 0) !== state.poll_answer_version) {
      return pollStep(deps, telegram, `/poll ${card.id}`, actor);
    }
    const index = Number(indexText);
    if (!indexText || !Number.isInteger(index) || index < 0 || !card.options[index]) throw new ApiError("VALIDATION_FAILED");
    if (card.own_answer?.included && card.own_answer.option_key === card.options[index]!.key) {
      return confirmSavedAnswer(card.id);
    }
    if (command === "/po") return preview(card.id, index, card.options[index]!.label);
    if ((state.poll_choice_index !== undefined || card.own_answer?.included || card.options[index]!.label.length > 64) && state.poll_choice_index !== index) throw new ApiError("CONCURRENT_MODIFICATION");
    await answerPoll(deps, actor, card.id, { option_key: card.options[index]!.key, expected_version: state.poll_answer_version }, `poll-form:${id}`);
    return confirmSavedAnswer(card.id);
  }
  if ((command !== "/poll" && command !== "/pv") || !id) return { text: text("buttons_only"), buttons: [[button("list", "/polls")]] };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new ApiError("VALIDATION_FAILED");
  const card = await getPoll(deps, actor, id.toLowerCase());
  delete state.poll_choice_index;
  state.poll_id = card.id; state.poll_token = nonce(); state.poll_version = card.version;
  state.poll_answer_version = card.own_answer?.version ?? 0;
  if (command === "/pv") {
    if (bot !== "resident") throw new ApiError("FORBIDDEN");
    if (card.state !== "open" || card.deadline_passed) {
      return pollStep(deps, telegram, `/poll ${card.id}`, actor);
    }
    if (!card.can_answer) throw new ApiError("NOT_FOUND");
    const index = Number(indexText);
    const option = card.options[index];
    if (!indexText || !Number.isInteger(index) || !option) throw new ApiError("VALIDATION_FAILED");
    if (!card.own_answer && option.label.length <= 64) {
      await answerPoll(deps, actor, card.id, { option_key: option.key, expected_version: 0 }, `poll-invite:${index}`);
      return confirmSavedAnswer(card.id);
    }
    if (!card.own_answer?.included) return preview(card.id, index, option.label);
  }
  await save();
  let body = text("card", { question: card.question, deadline: fmtDate(card.closes_at), status: text(`state.${card.state}`) });
  const own = card.own_answer;
  if (own && card.state !== "canceled") body += "\n" + (own.included
    ? text(card.can_answer && bot === "resident" ? "own" : "own_final", { choice: card.options.find(o => o.key === own.option_key)?.label ?? "—" })
    : text("excluded"));
  const rows: InlineButton[][] = [];
  if (card.state === "canceled") body += "\n" + text("canceled", { reason: card.cancel_reason });
  else {
    if (bot === "resident" && card.can_answer) {
      rows.push(...pollOptionRows(card.options,lang,deps.templates,(index,long)=>`/${long || own?.included ? "po" : "pc"} ${state.poll_token} ${index}`));
    } else if (card.state === "open" && card.deadline_passed) body += "\n" + text("pending_result");
    else if (card.state === "open" && bot === "resident") body += "\n" + text("no_access");
    if (card.state === "closed" && card.can_results) {
      const result = await getPollResults(deps, actor, card.id);
      body += "\n" + text("result", { count: result.participants_count, items: safeBlock(result.distribution.map(d =>
        `${esc(card.options.find(o => o.key === d.option_key)?.label ?? "—")}: ${esc(d.count)}`).join("\n")) });
    }
  }
  rows.push([button("refresh", `/poll ${card.id}`), button("list", "/polls")]);
  return { text: body, buttons: rows };
}
