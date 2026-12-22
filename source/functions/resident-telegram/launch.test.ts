import { assertEquals, assertRejects } from "@std/assert";
import { ApiError } from "../../core/src/errors/api.ts";
import { telegramStartRoute, verifyLaunch } from "./launch.ts";

// Подпись рассчитана отдельно: HMAC-SHA256 с ключом HMAC(WebAppData, token).
const raw = "auth_date=1797091200&start_param=request_58d6f044-af6c-47e4-ab92-8a35e40728da&user=%7B%22id%22%3A12345%7D&hash=1570cfe2a7e4667917c71e80073dfa623f4c80ed113f4719bc992e1068a07234";
const token = "123456:resident-test-token";
const now = 1797091200000;

Deno.test("Telegram validates and routes a signed launch", async () => {
  const launch = await verifyLaunch(raw, token, now);
  assertEquals(launch.telegramId, "12345");
  assertEquals(launch.route, "#requests/58d6f044-af6c-47e4-ab92-8a35e40728da");
});

Deno.test("Telegram rejects changed user, wrong bot, duplicate fields and expired launch", async () => {
  await assertRejects(() => verifyLaunch(raw.replace("12345", "12346"), token, now), ApiError);
  await assertRejects(() => verifyLaunch(raw, "different-bot", now), ApiError);
  await assertRejects(() => verifyLaunch(raw + "&user=%7B%22id%22%3A12345%7D", token, now), ApiError);
  await assertRejects(() => verifyLaunch(raw, token, now + 301000), ApiError);
});

Deno.test("Telegram routes the resident profile and supported UUID targets", () => {
  assertEquals(telegramStartRoute("profile"), "#profile");
  assertEquals(telegramStartRoute("profile_58d6f044-af6c-47e4-ab92-8a35e40728da"), "#/");
  assertEquals(telegramStartRoute("application_58d6f044-af6c-47e4-ab92-8a35e40728da"), "#applications/58d6f044-af6c-47e4-ab92-8a35e40728da");
  assertEquals(telegramStartRoute("poll_58d6f044-af6c-47e4-ab92-8a35e40728da"), "#polls/58d6f044-af6c-47e4-ab92-8a35e40728da");
  assertEquals(telegramStartRoute("outage_58d6f044-af6c-47e4-ab92-8a35e40728da"), "#alerts/outage/58d6f044-af6c-47e4-ab92-8a35e40728da");
  assertEquals(telegramStartRoute("request-action_58d6f044-af6c-47e4-ab92-8a35e40728da"), "#requests/58d6f044-af6c-47e4-ab92-8a35e40728da/action");
  assertEquals(telegramStartRoute("request_https://example.com"), "#/");
  assertEquals(telegramStartRoute(null), "#/");
});
