import type { Plugin, Connect } from "vite";
import { STAFF_ROLES } from "../core/src/pdp/types";
import { staffGuideResource } from "../functions/api/staff-guide-resource";

export function staffGuidePreview(apiOrigin: string | undefined, directory: URL): Plugin {
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/staff-guide" || url.pathname.startsWith("/staff-guide/")) {
      res.writeHead(404, { "Cache-Control": "no-store" }).end();
      return;
    }
    if (url.pathname !== "/v1/staff-guide") return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const finish = (status: number, data: unknown) => {
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    const fail = (status: number, message: string) => finish(status, { error: { message } });
    if (req.method !== "GET") return fail(405, "Метод недоступен");
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) return fail(401, "Войдите в кабинет");
    if (!apiOrigin) return fail(503, "Проверка входа недоступна");
    try {
      const me = new URL("/functions/v1/api/v1/meta/me", apiOrigin);
      const region = url.searchParams.get("forceFunctionRegion");
      if (region) me.searchParams.set("forceFunctionRegion", region);
      const response = await fetch(me, { headers: { authorization }, redirect: "error", signal: AbortSignal.timeout(12000) });
      if (response.status === 401) return fail(401, "Войдите в кабинет");
      if (response.status === 403) return fail(403, "Требуется доступ сотрудника");
      if (!response.ok) return fail(503, "Проверка входа недоступна");
      const identity = await response.json();
      if (!Array.isArray(identity.effective_roles) || !STAFF_ROLES.some(role => identity.effective_roles.includes(role))) {
        return fail(403, "Требуется доступ сотрудника");
      }
      const data = await staffGuideResource(directory, url.searchParams.get("photo"));
      if (!data) return fail(404, "Изображение не найдено");
      finish(200, data);
    } catch {
      fail(503, "Не удалось загрузить руководство");
    }
  };
  return {
    name: "private-staff-guide",
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
