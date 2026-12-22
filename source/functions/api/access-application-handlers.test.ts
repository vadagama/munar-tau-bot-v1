import { assertEquals } from "@std/assert";
import { ACCESS_APPLICATION_ROUTES } from "./access-application-handlers.ts";
import { matchRoute, type RouteContext } from "./handlers.ts";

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


Deno.test("ZAY: кабинет получает только виды с назначением в среде жителя", async () => {
  const url = new URL("https://example.test/v1/resident/access-applications/context");
  const route = matchRoute("GET", url.pathname)!.route;
  const assignments = new Map([
    [false, [{ kind: "gate_opening" }, { kind: "parking_access" }]],
    [true, [{ kind: "cleaning" }]],
  ]);
  for (const isTest of [false, true]) {
    const actor = { person: { id: "resident", status: "active", isTest } };
    const deps = { db: { query: async (sql: string, params: unknown[]) => {
      if (sql.includes("from access_application_assignment")) {
        assertEquals(params, [isTest]);
        return await Promise.resolve(assignments.get(isTest));
      }
      return [];
    } } };
    const result = await route.handler({ url, actor, deps } as unknown as RouteContext);
    assertEquals((result.body as { kinds: string[] }).kinds, assignments.get(isTest)!.map(row => row.kind));
  }
});
