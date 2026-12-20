// Тот же обработчик, что в Edge Functions. Auth, REST и Storage обслуживает Kong.
import { handle as api } from "../../functions/api/index.ts";
import { handle as bot } from "../../functions/bot-webhook/index.ts";
import {
  handle as jobs,
  telegramSendMessage,
} from "../../functions/jobs/index.ts";
import { handle as resident } from "../../functions/resident-telegram/index.ts";
import { handleWorker } from "../../functions/worker-telegram/index.ts";

const env = (name: string) => Deno.env.get(name);
const handlers = new Map<string, typeof api>([
  ["api", api],
  ["bot-webhook", bot],
  ["resident-telegram", resident],
  ["worker-telegram", handleWorker],
]);
// Telegram Mini App buttons require HTTPS. A sandbox bot on this Mac sends the
// corresponding localhost address as text; Telegram Desktop can open that cabinet.
function localMessage(text: string, markup: unknown) {
  if (
    !markup || typeof markup !== "object" || !("inline_keyboard" in markup) ||
    !Array.isArray(markup.inline_keyboard)
  ) return { text, markup };
  const links: string[] = [];
  const keyboard = markup.inline_keyboard.map((row) =>
    row.filter((button: { web_app?: { url?: string } }) => {
      const url = button.web_app?.url;
      if (!url) return true;
      const target = new URL(url);
      const origin = {
        "osi-resident.pages.dev": "http://localhost:5174",
        "osi-worker.pages.dev": "http://localhost:5188",
      }[target.hostname];
      if (!origin) return true;
      links.push(
        origin + target.pathname + target.search.replaceAll("&", "&amp;"),
      );
      return false;
    })
  ).filter((row) => row.length);
  return {
    text: [text, ...links].join("\n"),
    markup: keyboard.length ? { inline_keyboard: keyboard } : undefined,
  };
}
Deno.serve({ hostname: "127.0.0.1", port: 55320 }, async (request) => {
  const url = new URL(request.url);
  const slug = url.pathname.match(/^\/functions\/v1\/([^/]+)/)?.[1];
  if (slug === "jobs") {
    if (
      request.headers.get("authorization") !==
        `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`
    ) {
      return new Response(null, { status: 401 });
    }
    return jobs(request, env, undefined, (chatId, text, bot, markup) => {
      const token = env(
        bot === "resident" ? "TELEGRAM_BOT_TOKEN" : "TELEGRAM_WORKER_BOT_TOKEN",
      );
      if (!token) throw new Error("Local Telegram bot is not configured");
      const local = localMessage(text, markup);
      return telegramSendMessage(token, chatId, local.text, local.markup);
    });
  }
  if (slug) {
    const handle = handlers.get(slug);
    return handle ? handle(request, env) : new Response(null, { status: 404 });
  }
  if (!/^\/(auth|storage|rest)\/v1\//.test(url.pathname)) {
    return new Response(null, { status: 404 });
  }
  url.host = "127.0.0.1:55321";
  return fetch(new Request(url, request), { redirect: "manual" });
});
