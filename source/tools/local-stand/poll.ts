// Bot API long polling для отдельного тестового бота. Webhook Frankfurt сохраняется.
const role = Deno.args[0];
if (role !== "resident" && role !== "worker") throw new Error("Unknown bot");
const worker = role === "worker";
const token = Deno.env.get(
  worker ? "TELEGRAM_WORKER_BOT_TOKEN" : "TELEGRAM_BOT_TOKEN",
);
const secret = Deno.env.get(
  worker ? "TELEGRAM_WORKER_WEBHOOK_SECRET" : "TELEGRAM_WEBHOOK_SECRET",
);
if (!token || !secret) throw new Error("Local bot configuration is missing");

async function call(method: string, body: Record<string, unknown>) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    },
  ).catch(() => {
    throw new Error("Telegram недоступен");
  });
  if (!response.ok) {
    throw new Error(`Telegram ${method}: HTTP ${response.status}`);
  }
  return (await response.json()).result;
}

if ((await call("getWebhookInfo", {})).url) {
  throw new Error("У тестового бота уже есть webhook");
}
let offset = 0;
while (true) {
  try {
    for (const update of await call("getUpdates", { offset, timeout: 30 })) {
      const response = await fetch(
        `http://127.0.0.1:55320/functions/v1/bot-webhook/${role}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-Telegram-Bot-Api-Secret-Token": secret,
          },
          body: JSON.stringify(update),
        },
      );
      if (!response.ok) {
        throw new Error(`Local webhook: HTTP ${response.status}`);
      }
      offset = update.update_id + 1;
    }
  } catch {
    console.error("Доставка обновления прервалась, повтор через 5 секунд");
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}
