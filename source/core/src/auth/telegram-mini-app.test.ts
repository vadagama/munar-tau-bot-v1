import { createHmac } from "node:crypto";
import { expect, it } from "vitest";
import { miniAppToken, miniAppTokenHash, verifyTelegramLaunch } from "./telegram-mini-app.ts";

const botToken = "123456:local-test-only";
const now = new Date("2026-12-13T08:00:00Z");
const seconds = Math.floor(now.getTime() / 1000);

function fixture(authDate = seconds, user = JSON.stringify({ id: 2645324214796000, first_name: "Тест" })) {
  const fields = [
    ["user", user], ["signature", "test-signature"], ["auth_date", String(authDate)],
    ["start_param", "request_10000000-0000-4000-8000-000000000001"],
  ];
  const data = fields.map(pair => pair.join("=")).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", key).update(data).digest("hex");
  return new URLSearchParams([...fields, ["hash", hash]]);
}

it("проверяет запуск по независимому HMAC и использует только подписанную цель", async () => {
  const params = fixture();
  const launch = await verifyTelegramLaunch(params.toString(), botToken, now);
  expect(launch).toEqual({
    telegramId: "2645324214796000", launchHash: params.get("hash"),
    startParam: "request_10000000-0000-4000-8000-000000000001",
  });
  params.sort();
  expect(await verifyTelegramLaunch(params.toString(), botToken, now)).toEqual(launch);
  params.set("start_param", "poll_10000000-0000-4000-8000-000000000002");
  await expect(verifyTelegramLaunch(params.toString(), botToken, now)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("отклоняет старый запуск, дату из будущего, дубли, другого бота и непригодный ID", async () => {
  const original = fixture().toString();
  for (const encoded of [
    fixture(seconds - 301).toString(), fixture(seconds + 31).toString(), `${original}&user=%7B%7D`,
    fixture(seconds, JSON.stringify({ id: "4242" })).toString(), fixture(seconds, JSON.stringify({ id: 5, is_bot: true })).toString(),
  ]) await expect(verifyTelegramLaunch(encoded, botToken, now)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  await expect(verifyTelegramLaunch(original, "999:other", now)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("повтор с тем же nonce выводит тот же токен, другой nonce даёт другой хеш", async () => {
  const original = "1".repeat(64);
  const launchHash = fixture().get("hash")!;
  const token = await miniAppToken("secret", launchHash, original);
  expect(await miniAppToken("secret", launchHash, original)).toEqual(token);
  expect(await miniAppToken("secret", launchHash, "2".repeat(64))).not.toEqual(token);
  expect(await miniAppTokenHash(token)).not.toEqual(token);
});
