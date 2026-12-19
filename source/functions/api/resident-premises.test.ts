import { assertEquals } from "@std/assert";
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
