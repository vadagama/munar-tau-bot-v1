import { residentProfileStartParam } from "../../bot/resident-card-route.ts";
import { isUuid } from "../../bot/text.ts";

type NoticeTargets = {
  request?: unknown;
  requestAction?: boolean;
  application?: unknown;
  incident?: unknown;
  outage?: unknown;
  poll?: unknown;
  profileButton?: string;
};

export function residentDirectAppUrl(username: string | undefined): string | undefined {
  if (username && /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)) return `https://t.me/${username}`;
}

export function residentLaunchMarkup(launchUrl: string, target: string, text: string) {
  const url = new URL(launchUrl);
  const directLink = url.hostname === "t.me";
  url.searchParams.set(directLink ? "startapp" : "open", target);
  return { inline_keyboard: [[{
    text,
    ...(directLink ? { url: url.toString() } : { web_app: { url: url.toString() } }),
  }]] };
}

export function residentMiniAppMarkup(username: string | undefined, markup: unknown, targets: NoticeTargets): unknown {
  const launchUrl = residentDirectAppUrl(username);
  if (!launchUrl || !markup || typeof markup !== "object") return markup;
  const keyboard = (markup as { inline_keyboard?: unknown }).inline_keyboard;
  if (!Array.isArray(keyboard) || keyboard.length !== 1 || !Array.isArray(keyboard[0]) || keyboard[0].length !== 1) return markup;
  const button = keyboard[0][0] as { text?: unknown; callback_data?: unknown } | null;
  if (!button || typeof button.text !== "string" || typeof button.callback_data !== "string") return markup;
  if (button.callback_data === "/status" && targets.profileButton) {
    return { inline_keyboard: [[{ text: targets.profileButton, url: `https://t.me/${username}?startapp=${residentProfileStartParam}` }]] };
  }
  const command = /^\/(request|gateapplication|incident|publication|poll) [^\s]+$/.exec(button.callback_data)?.[1];
  const kind = command === "request" ? "request"
    : command === "gateapplication" ? "application"
    : command === "incident" ? "incident"
    : command === "publication" ? "outage"
    : command === "poll" ? "poll" : null;
  const id = kind ? targets[kind] : undefined;
  if (!kind || typeof id !== "string" || !isUuid(id)) return markup;
  const target = kind === "request" && targets.requestAction ? "request-action" : kind;
  return residentLaunchMarkup(launchUrl, `${target}_${id}`, button.text);
}
