import { assertEquals } from "@std/assert";
import { ACCESS_APPLICATION_ROUTES } from "./access-application-handlers.ts";
import { matchRoute } from "./handlers.ts";

Deno.test("ZAY: служебные и жительские маршруты зарегистрированы без затенения статических адресов", () => {
  for (const route of ACCESS_APPLICATION_ROUTES) {
    assertEquals(route.evaluateAs, "effective");
    const path = route.path.replace(":id", "11111111-1111-4111-8111-111111111111");
    assertEquals(matchRoute(route.method, path)?.route.path, route.path);
  }
});

Deno.test("ZAY: создание и редактирование видов удалены из API настроек", () => {
  assertEquals(matchRoute("POST", "/v1/access-applications/variants"), null);
  assertEquals(matchRoute("PATCH", "/v1/access-applications/variants/11111111-1111-4111-8111-111111111111"), null);
});
