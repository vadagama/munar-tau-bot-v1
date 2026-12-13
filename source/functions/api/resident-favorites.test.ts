import { assertEquals, assertRejects } from "@std/assert";
import { ApiError } from "../../core/src/errors/api.ts";
import { matchRoute, type RouteContext } from "./handlers.ts";

const base = "/v1/resident/favorites";
const sourceId = "12345678-1234-4123-8123-123456789abc";
const item = `${base}/request/${sourceId}`;

Deno.test("FAV: общие маршруты избранного работают от действующего профиля", () => {
  assertEquals(matchRoute("GET", base)?.route.evaluateAs, "effective");
  for (const method of ["GET", "PUT", "DELETE"]) {
    const matched = matchRoute(method, item);
    assertEquals(matched?.route.evaluateAs, "effective");
    assertEquals(matched?.params, { type: "request", source_id: sourceId });
  }
  assertEquals(matchRoute("POST", item), null);
});

Deno.test("FAV: маршрут принимает только идентификатор источника, снимок создаёт сервер", async () => {
  const matched = matchRoute("PUT", item)!;
  const error = await assertRejects(() => matched.route.handler({
    body: { description: "Подменённый снимок" },
    params: matched.params,
  } as unknown as RouteContext), ApiError);
  assertEquals(error.code, "VALIDATION_FAILED");
});
