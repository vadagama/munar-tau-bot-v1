import { filterVariantPremises, listResidentVariants, loadVariant } from "../domains/access-applications/application-variants.ts";
import { createGateDraft, type DraftEdit } from "../domains/access-applications/gate-drafts.ts";
import { parseGateId } from "../domains/access-applications/gate-input.ts";
import { listApplicationFiles, listApplicationMessages, listApplicationPremises, listOwnApplications, requireGateCard } from "../domains/access-applications/gate-queries.ts";
import { applicationActions, performApplicationAction, type ApplicationAction } from "../domains/access-applications/application-actions.ts";
import { listAvailableBarriers } from "../domains/access-applications/gate-settings.ts";
import { submitGateDraft } from "../domains/access-applications/gate-submission.ts";
import { acceptGateApplication } from "../domains/access-applications/gate-reaction.ts";
import { createPassDraft, listPassKinds, listPassBuildings, listPassPremises, listPassRecipients, passKind, submitPassDraft, type PassKind } from "../domains/access-applications/pass-applications.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import type { Row } from "../domains/registry/validation.ts";
import { fileUrl, prepareFile } from "../domains/requests/files.ts";
import { ApiError } from "../errors/api.ts";
import type { Actor } from "../pdp/types.ts";
import { message, messageButton, safeBlock } from "../templates/message.ts";
import { loadDialog, saveDialog } from "./dialog.ts";
import { btn, type BotReply, type InlineButton } from "./keyboard.ts";
import { actorForTelegram } from "./registration.ts";
import { esc, fmtDate } from "./text.ts";
import { parseVisitWhen } from "./visit-time.ts";

export const APPLICATION_COMMANDS = ["/applications", "/newapplication", "/gateapplication", "/ga", "/gasend", "/gafile", "/gaact", "/gaedit", "/gathread"];
export const STAFF_APPLICATION_COMMANDS = ["/gaaccept", "/gastaff"];
type Choice = { id: string; label: string };
type Form = {
  token: string; step: "places" | "barriers" | "plate" | "arrival" | "date" | "track" | "recipients" | "entrance" | "comment" | "buildings" | "description";
  kind?: PassKind; recipient?: string; entrance?: string; variantId?: string; track?: string; comment?: string;
  edit?: DraftEdit;
  place?: string; building?: string; barrier?: string; plate?: string; scheduled?: boolean; arrival?: string;
};
const commandId = (value: unknown) => parseGateId(value, "Откройте заявку из списка");

export async function staffApplicationStep(
  deps: RegistryDeps, telegramId: string, input: string, providedActor?: Actor,
): Promise<BotReply> {
  const actor = providedActor ?? await actorForTelegram(deps, telegramId);
  if (!actor || deps.bot !== "worker") throw new ApiError("FORBIDDEN");
  const [command, id, version] = input.trim().split(/\s+/);
  if (command === "/gastaff") {
    const app = await requireGateCard(deps.db, actor, commandId(id));
    if (app.state === "draft") throw new ApiError("NOT_FOUND");
    const lang = actor.profile.language;
    const t = (name: string, vars: Row = {}) => message(deps.templates, lang, `access_application.${name}`, vars);
    const status = t(app.state === "new" ? "submitted" : app.state);
    const content = app.kind === "gate_opening"
      ? t("card", { number: app.number, barrier: app.barrier_name, plate: app.plate_number, status })
      : t("pass_card", { number: app.number, kind: t(app.kind), status });
    return {
      text: [app.variant_name ? esc(app.variant_name) : "", content, app.target_building_name ? t("building_line", { name: app.target_building_name }) : "", app.processing_due_at ? t("processing_due", { time: fmtDate(app.processing_due_at) }) : "", app.applicant_comment ? t("comment_line", { body: app.applicant_comment }) : "", ...(app.track_url ? [t("track_line", { link: app.track_url })] : [])].filter(Boolean).join("\n"),
      buttons: app.state === "new" && app.assigned_person_id === actor.person.id ? [[btn(
        messageButton(deps.templates, lang, "access_application.controls", "accept"), `/gaaccept ${app.id} ${app.version}`,
      )]] : [],
    };
  }
  const result = await acceptGateApplication(deps, actor, commandId(id), Number(version));
  return message(deps.templates, actor.profile.language, "access_application.accepted", { number: result.number });
}

export async function applicationStep(
  deps: RegistryDeps, telegramId: string, input: string, providedActor?: Actor,
): Promise<BotReply> {
  const actor = providedActor ?? await actorForTelegram(deps, telegramId);
  if (!actor || deps.bot === "worker") throw new ApiError("FORBIDDEN");
  const lang = actor.profile.language;
  const state = await loadDialog(deps.db, telegramId, "resident", actor.profile.id, actor.emulation?.sessionId ?? null, "access-applications");
  const [command, arg, action, index] = input.trim().split(/\s+/);
  const t = (key: string, vars: Row = {}) => message(deps.templates, lang, `access_application.${key}`, vars);
  const b = (id: string, data: string, vars: Row = {}) => btn(
    messageButton(deps.templates, lang, "access_application.controls", id, vars), data,
  );
  const back = () => [b("list", "/applications")];
  const threadLine = (item: { author_name: string; text: string; gate_opened_at: string | null; gate_outcome: string | null }, max: number) => {
    const outcome = item.gate_opened_at ? t("opened_at", { time: fmtDate(item.gate_opened_at) })
      : item.gate_outcome === "not_opened" ? t("not_opened") : "";
    return t("thread", { name: item.author_name.slice(0, 50), body: [outcome, item.text.slice(0, max)].filter(Boolean).join(" ") });
  };
  const save = () => saveDialog(deps.db, telegramId, "resident", state);
  const offset = (value: unknown) => {
    const n = Number(value ?? 0);
    if (!Number.isSafeInteger(n) || n < 0 || n > 100000 || n % 8 !== 0) throw new ApiError("VALIDATION_FAILED");
    return n;
  };
  function pages(at: number, more: boolean, commandPrefix: string): InlineButton[][] {
    const row = [
      ...(at ? [b("previous", `${commandPrefix} ${at - 8}`)] : []),
      ...(more ? [b("next", `${commandPrefix} ${at + 8}`)] : []),
    ];
    return row.length ? [row] : [];
  }

  async function card(id: string): Promise<BotReply> {
    const row = await requireGateCard(deps.db, actor!, id);
    if (row.author_person_id !== actor!.person.id) throw new ApiError("NOT_FOUND");
    const draft = row.state === "draft";
    state.application_id = row.id;
    delete state.application_form;
    delete state.application_action;
    await save();
    const vars = { number: row.number, barrier: row.barrier_name, plate: row.plate_number,
      status: draft ? "" : t(row.state === "new" ? "submitted" : row.state) };
    const text = row.kind === "gate_opening" ? t(draft ? "draft" : "card", vars) : [
      t("pass_card", { number: row.number ?? t("draft_label"), kind: t(row.kind), status: draft ? t("draft_label") : vars.status }),
      ...(row.plate_number ? [t("pass_plate", { plate: row.plate_number })] : []),
      ...(row.recipient_name ? [t("pass_recipient", { name: row.recipient_name })] : []),
      ...(row.entrance ? [t("pass_entrance", { name: row.entrance })] : []),
      ...(draft && row.kind === "entrance_pass" ? [t("photo_required")] : []),
    ].join("\n");
    const files = await listApplicationFiles(deps.db, actor!, row.id);
    const actions = applicationActions(actor!, row);
    const recent = !draft ? (await listApplicationMessages(deps.db, actor!, row.id, 3)).reverse() : [];
    const thread = recent.map(item => threadLine(item, 600));
    return {
      text: [row.variant_name ? esc(row.variant_name) : "", text, row.target_building_name ? t("building_line", { name: row.target_building_name }) : "", row.processing_due_at ? t("processing_due", { time: fmtDate(row.processing_due_at) }) : "", row.applicant_comment ? t("comment_line", { body: row.applicant_comment }) : "", ...(row.track_url ? [t("track_line", { link: row.track_url })] : []), ...thread].filter(Boolean).join("\n"),
      buttons: [
        ...files.filter(file => file.status === "complete").map(file => [b("image", `/gafile ${file.id}`)]),
        ...(draft ? [[b("send", `/gasend ${row.id} ${row.version}`), b("edit", `/gaedit ${row.id}`)]]
          : [[b("conversation", `/gathread ${row.id}`)]]),
        ...actions.map(action => [b(action, `/gaact ${action} ${row.version}`)]),
        back(),
      ],
    };
  }

  if (command === "/applications") {
    const archive = arg === "archive";
    const at = offset(archive ? action : arg);
    delete state.application_id;
    delete state.application_form;
    delete state.application_action;
    await save();
    const rows = await listOwnApplications(deps.db, actor, at, archive);
    return { text: t("list"), buttons: [
      [b("new", "/newapplication")],
      ...rows.slice(0, 8).map(row => [row.number
        ? b("option", `/gateapplication ${row.id}`, { name: row.number })
        : b("draft", `/gateapplication ${row.id}`)]),
      ...pages(at, rows.length > 8, archive ? "/applications archive" : "/applications"),
      [archive ? b("list", "/applications") : b("archive", "/applications archive")],
    ] };
  }
  if (command === "/gateapplication") return card(commandId(arg));
  if (command === "/gathread") {
    const id = commandId(arg);
    const current = await requireGateCard(deps.db, actor, id);
    if (current.author_person_id !== actor.person.id || current.state === "draft") throw new ApiError("NOT_FOUND");
    const at = offset(action);
    const rows = await listApplicationMessages(deps.db, actor, id, 9, at);
    return { text: [t("conversation"), ...rows.slice(0, 8).reverse()
      .map(item => threadLine(item, 300))].join("\n"),
      buttons: [...pages(at, rows.length > 8, `/gathread ${id}`), [b("option", `/gateapplication ${id}`, { name: current.number })]] };
  }
  if (command === "/gaact") {
    const id = commandId(state.application_id);
    const current = await requireGateCard(deps.db, actor, id);
    const version = Number(action);
    const operation = arg === "request_cancel" ? "cancel" : arg as ApplicationAction;
    if (current.version !== version || current.author_person_id !== actor.person.id ||
        !applicationActions(actor, current).includes(operation)) throw new ApiError("INVALID_TRANSITION");
    if (operation === "confirm" || operation === "cancel") {
      await performApplicationAction(deps, actor, id, operation, version, "", `application-bot:${id}:${version}:${operation}`);
      return card(id);
    }
    state.application_action = { id, operation, version };
    await save();
    return { text: t("write"), buttons: [back()] };
  }
  const pending = state.application_action as { id: string; operation: ApplicationAction; version: number } | undefined;
  if (pending && command && !command.startsWith("/")) {
    const { id, operation, version } = pending;
    await performApplicationAction(deps, actor, id, operation, version, input, `application-bot:${id}:${version}:${operation}`);
    return card(id);
  }
  if (command === "/gasend") {
    const id = commandId(arg);
    const version = Number(action);
    const current = await requireGateCard(deps.db, actor, id);
    const submit = current.kind === "gate_opening" ? submitGateDraft : submitPassDraft;
    await submit(deps, actor, id, version, `gate-bot:submit:${id}:${version}`);
    return card(id);
  }
  if (command === "/gafile") {
    const id = commandId(arg);
    if (!deps.fileStorage) throw new ApiError("INVALID_TRANSITION");
    const [owner] = await deps.db.query<{ access_application_id: string }>(
      "select access_application_id from attachment where id=$1 and owner_type='access_application'", [id],
    );
    if (!owner) throw new ApiError("NOT_FOUND");
    const current = await requireGateCard(deps.db, actor, owner.access_application_id);
    if (current.author_person_id !== actor.person.id) throw new ApiError("NOT_FOUND");
    const result = await fileUrl(deps, deps.fileStorage, actor, id);
    return { text: t("file_link", { body: safeBlock(`<a href="${esc(String(result.url))}">${esc(b("image", "/applications").text)}</a>`) }),
      buttons: [[b("option", `/gateapplication ${owner.access_application_id}`, { name: b("list", "/applications").text })]] };
  }
  if (command === "/newapplication" || command === "/ga" && arg === "variants") {
    delete state.application_id;
    delete state.application_form;
    delete state.application_action;
    await save();
    const variants = await listResidentVariants(deps.db, actor);
    if (arg === "variants") {
      const at = offset(action);
      return { text: t("new"), buttons: [
        ...variants.slice(at, at + 8).map(item => [b("option", `/ga variant ${item.id}`, { name: item.name })]),
        ...pages(at, variants.length > at + 8, "/ga variants"), back(),
      ] };
    }
    const kinds = await listPassKinds(deps.db, actor);
    const names = await deps.db.query<{ kind: string; name: string }>(
      "select kind,name from access_application_kind_settings where name is not null",
    );
    const label = (kind: string, fallback: string, command: string) => {
      const name = names.find(item => item.kind === kind)?.name;
      return name ? b("option", command, { name }) : b(fallback, command);
    };
    return { text: t("new"), buttons: [[label("gate_opening", "gate", "/ga start")],
      ...kinds.map(kind => [label(kind, kind, `/ga start ${kind}`)]),
      ...(variants.length ? [[b("more_kinds", "/ga variants")]] : []), back()] };
  }
  if (command === "/ga" && (arg === "start" || arg === "variant")) {
    const variant = arg === "variant" ? (await listResidentVariants(deps.db, actor)).find(item => item.id === action) : undefined;
    if (arg === "variant" && !variant) throw new ApiError("NOT_FOUND");
    const kind = variant?.kind === "gate_opening" || !action ? undefined : passKind(variant?.kind ?? action);
    if (kind && !variant && !(await listPassKinds(deps.db, actor)).includes(kind)) throw new ApiError("NOT_FOUND");
    const step = !kind && !variant ? "barriers" : kind === "cleaning" || kind === "entrance_pass" && !variant ? "buildings" : "places";
    state.application_form = { token: crypto.randomUUID().slice(0, 8), step, kind, variantId: variant?.id };
    delete state.application_id;
    delete state.application_action;
  }
  if (command === "/gaedit") {
    const row = await requireGateCard(deps.db, actor, commandId(arg), { write: true });
    if (row.state !== "draft") throw new ApiError("INVALID_TRANSITION");
    state.application_form = {
      token: crypto.randomUUID().slice(0, 8),
      step: row.kind === "gate_opening" && !row.variant_id ? "barriers"
        : row.kind === "cleaning" || row.kind === "entrance_pass" && !row.variant_id ? "buildings" : "places",
      kind: row.kind === "gate_opening" ? undefined : passKind(row.kind), variantId: row.variant_id ?? undefined, edit: { id: row.id, version: row.version },
    };
    delete state.application_id;
    delete state.application_action;
  }
  const form = state.application_form as Form | undefined;
  if (!form) return { text: t("list"), buttons: [back()] };
  const variant = await loadVariant(deps.db, actor, form.variantId, form.kind ?? "gate_opening");
  const choices = async (step: "places" | "barriers" | "recipients" | "buildings"): Promise<Choice[]> => {
    if (step === "buildings") return listPassBuildings(deps.db, actor, form.kind === "cleaning" ? "cleaning" : "entrance_pass");
    if (step === "recipients" && form.kind && (form.building || form.place)) {
      const recipients = await listPassRecipients(deps.db, actor, (form.building || form.place)!, form.kind, !!form.building);
      return recipients.map(person => ({ id: person.id, label: person.id === actor.person.id
        ? b("self", "/applications").text : person.full_name }));
    }
    if (step === "places") {
      const places = await (form.kind ? listPassPremises(deps.db, actor, form.kind) : listApplicationPremises(deps.db, actor));
      return filterVariantPremises(deps.db, variant, places);
    }
    return (await listAvailableBarriers(deps.db, actor, variant)).map(({ id, name }) => ({ id, label: name }));
  };
  async function finish(): Promise<BotReply> {
    if (variant && variant.comment_mode !== "hidden" && form!.step !== "comment") {
      form!.step = "comment";
      return prompt();
    }
    const custom = variant ? { variant_id: variant.id, applicant_comment: form!.comment } : {};
    const draft = form!.kind
      ? await createPassDraft(deps, actor!, {
          ...custom, kind: form!.kind, premises_id: form!.place, recipient_person_id: form!.recipient,
          target_building_id: form!.building, barrier_id: form!.barrier,
          ...(form!.kind === "cleaning" ? { applicant_comment: form!.comment } : {}),
          entrance: form!.entrance, plate_number: form!.plate,
        }, `pass-bot:draft:${telegramId}:${form!.token}`, form!.edit)
      : await createGateDraft(deps, actor!, {
          ...custom, premises_id: form!.place, barrier_id: form!.barrier, plate_number: form!.plate,
          arrival_mode: form!.scheduled ? "scheduled" : "on_arrival", expected_arrival_at: form!.arrival,
          track_url: form!.track ?? null,
        }, `gate-bot:draft:${telegramId}:${form!.token}`, form!.edit);
    return card(draft.id);
  }
  async function prompt(at = 0): Promise<BotReply> {
    await save();
    if (form!.step === "places" || form!.step === "barriers" || form!.step === "recipients" || form!.step === "buildings") {
      const items = await choices(form!.step);
      if (!items.length) return { text: t("unavailable"), buttons: [back()] };
      return { text: t(variant && form!.step === "barriers" ? "choose_barrier" : form!.step), buttons: [
        ...items.slice(at, at + 8).map(item => [b("option", `/ga ${form!.token} pick ${item.id}`, { name: item.label })]),
        ...pages(at, items.length > at + 8, `/ga ${form!.token} page`), back(),
      ] };
    }
    const controls = form!.step === "arrival"
      ? [[b("on_arrival", `/ga ${form!.token} now`), b("scheduled", `/ga ${form!.token} later`)]]
      : form!.step === "track" && variant?.track_mode !== "required" ? [[b("skip", `/ga ${form!.token} skip`)]]
      : (form!.step === "description" || form!.step === "comment" && variant?.comment_mode === "optional") ? [[b("skip_comment", `/ga ${form!.token} skip`)]] : [];
    return { text: t(form!.step === "track" && variant?.track_mode === "required" ? "track_required" : form!.step), buttons: [...controls, back()] };
  }
  if (command === "/gaedit") return prompt();
  if (command === "/ga") {
    if (arg === "start" || arg === "variant") return prompt();
    if (arg !== form.token) throw new ApiError("INVALID_TRANSITION");
    if (action === "page") return prompt(offset(index));
    if (action === "pick" && (form.step === "places" || form.step === "barriers" || form.step === "recipients" || form.step === "buildings")) {
      const selected = (await choices(form.step)).find(item => item.id === index);
      if (!selected) throw new ApiError("VALIDATION_FAILED");
      if (form.step === "places") {
        form.place = selected.id;
        form.step = form.kind ? "recipients" : "barriers";
      } else if (form.step === "buildings") {
        form.building = selected.id;
        form.step = form.kind === "cleaning" ? "description" : "recipients";
      } else if (form.step === "recipients") {
        form.recipient = selected.id;
        form.step = form.kind === "permanent_vehicle" && !variant ? "barriers" : "plate";
        if (form.kind === "entrance_pass") {
          if (form.building) return finish();
          const places = await listPassPremises(deps.db, actor, form.kind);
          const entrance = places.find(place => place.id === form.place)?.entrance;
          if (entrance !== null && entrance !== undefined) return finish();
          form.step = "entrance";
        }
      } else { form.barrier = selected.id; form.step = "plate"; }
      return prompt();
    }
    if (form.step === "arrival" && (action === "now" || action === "later")) {
      form.scheduled = action === "later";
      if (!form.scheduled && variant?.track_mode === "hidden") return finish();
      form.step = form.scheduled ? "date" : "track";
      return prompt();
    }
  }
  if (command && !command.startsWith("/") && form.step === "plate") {
    if (input.trim().length > 300) throw new ApiError("VALIDATION_FAILED");
    form.plate = input.trim();
    if (form.kind) return finish();
    form.step = "arrival";
    return prompt();
  }
  if (command && !command.startsWith("/") && form.step === "entrance") {
    form.entrance = input.trim();
    return finish();
  }
  if (command && !command.startsWith("/") && form.step === "date") {
    const date = parseVisitWhen(input);
    if (!date) return prompt();
    form.arrival = date.start;
    if (variant?.track_mode === "hidden") return finish();
    form.step = "track";
    return prompt();
  }
  const skipped = command === "/ga" && action === "skip";
  const typed = !!command && !command.startsWith("/");
  if (form.step === "track" && (skipped || typed)) {
    form.track = skipped ? undefined : input.trim();
    return finish();
  }
  if (form.step === "description" && (skipped || typed)) {
    form.comment = skipped ? undefined : input.trim();
    return finish();
  }
  if (form.step === "comment" && (skipped || typed)) {
    form.comment = skipped ? undefined : input.trim();
    return finish();
  }
  return prompt();
}

export async function queueApplicationAttachment(deps: RegistryDeps, telegramId: string, telegramMessage: Row): Promise<BotReply> {
  const actor = await actorForTelegram(deps, telegramId);
  if (!actor) throw new ApiError("FORBIDDEN");
  const state = await loadDialog(deps.db, telegramId, "resident", actor.profile.id, actor.emulation?.sessionId ?? null);
  const id = commandId(state.application_id);
  const photo = (telegramMessage.photo as Row[] | undefined)?.at(-1);
  const video = telegramMessage.video as Row | undefined;
  const file = (telegramMessage.document ?? video ?? photo) as Row | undefined;
  if (!file || typeof file.file_id !== "string") throw new ApiError("FILE_LIMIT");
  const saved = await prepareFile(deps, actor, {
    owner_type: "access_application", owner_id: id, filename: file.file_name ?? (video ? "video.mp4" : "photo.jpg"),
    mime: file.mime_type ?? (video ? "video/mp4" : photo ? "image/jpeg" : undefined), size: file.file_size,
  });
  await deps.db.query(
    "insert into request_upload_job(attachment_id,telegram_file_id,person_id,bot) values ($1,$2,$3,'resident') on conflict do nothing",
    [saved.attachment_id, file.file_id, actor.person.id],
  );
  return { text: message(deps.templates, actor.profile.language, "access_application.waiting_image"),
    buttons: [[btn(messageButton(deps.templates, actor.profile.language, "access_application.controls", "draft"), `/gateapplication ${id}`)]] };
}
