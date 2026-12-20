// Тот же обработчик, что в Edge Functions. Auth, REST и Storage обслуживает Kong.
import { handle as api } from "../../functions/api/index.ts";
import { handle as bot } from "../../functions/bot-webhook/index.ts";
import { handle as jobs } from "../../functions/jobs/index.ts";
import { handle as resident } from "../../functions/resident-telegram/index.ts";
import { handleWorker } from "../../functions/worker-telegram/index.ts";

const env = (name: string) => Deno.env.get(name);
const handlers = new Map<string, typeof api>([
  ["api", api], ["bot-webhook", bot], ["resident-telegram", resident], ["worker-telegram", handleWorker],
]);
Deno.serve({ hostname: "127.0.0.1", port: 55320 }, async (request) => {
  const url = new URL(request.url);
  const slug = url.pathname.match(/^\/functions\/v1\/([^/]+)/)?.[1];
  if (slug === "jobs") {
    if (request.headers.get("authorization") !== `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`) {
      return new Response(null, { status: 401 });
    }
    return jobs(request, env);
  }
  if (slug) {
    const handle = handlers.get(slug);
    return handle ? handle(request, env) : new Response(null, { status: 404 });
  }
  if (!/^\/(auth|storage|rest)\/v1\//.test(url.pathname)) return new Response(null, { status: 404 });
  url.host = "127.0.0.1:55321";
  return fetch(new Request(url, request), { redirect: "manual" });
});
