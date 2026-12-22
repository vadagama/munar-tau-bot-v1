import { assertEquals, assertThrows } from "@std/assert";
import { ApiError } from "../../core/src/errors/api.ts";
import { invitationToken } from "./resident-invite.ts";
import { matchRoute, type RouteContext } from "./handlers.ts";

Deno.test("REG-11: номера помещений идут по возрастанию без изменения значений", async () => {
  const path = "/v1/resident/premises/numbers";
  const numbers = ["1", "10", "11", "12", "2", "2А", "5", "9", "12/10", "12/2"];
  const result = await matchRoute("GET", path)!.route.handler({
    realActor: { person: { status: "active", id: "resident", isTest: true } },
    url: new URL("https://example.test" + path + "?kind=apartment&building_id=12345678-1234-4123-8123-123456789abc"),
    deps: { db: { query: () => Promise.resolve(numbers.map(number => ({ number }))) } },
  } as unknown as RouteContext);
  assertEquals(result.body, { items: ["1", "2", "2А", "5", "9", "10", "11", "12", "12/2", "12/10"] });
});

Deno.test("REG-03: ручной ввод принимает приглашения в чат и Mini App", () => {
  const token = "a".repeat(32);
  const base = "https://t.me/example_resident_bot?";
  for (const param of ["start", "startapp"]) {
    assertEquals(invitationToken(base + param + "=invite_" + token, "example_resident_bot"), token);
  }
  assertThrows(
    () => invitationToken(base + "start=invite_" + token + "&startapp=invite_" + token, "example_resident_bot"),
    ApiError,
    "Вставьте ссылку",
  );
});
