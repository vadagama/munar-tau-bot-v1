import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";
import { staffGuideResource } from "../functions/api/staff-guide-resource";

export function staffGuidePreview(apiOrigin: string): Plugin {
  const assets = new URL("../functions/api/staff-guide/assets/", import.meta.url);
  return {
    name: "private-staff-guide-preview",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (url.pathname !== "/v1/staff-guide") return next();

        const reply = (status: number, data: unknown) => {
          res.writeHead(status, {
            "Cache-Control": "no-store",
            "Content-Type": "application/json; charset=utf-8",
          }).end(JSON.stringify(data));
        };
        const fail = (status: number, code: string, message: string) => reply(status, { error: { code, message } });
        if (req.method !== "GET") return fail(405, "METHOD_NOT_ALLOWED", "Метод недоступен");
        const authorization = req.headers.authorization;
        if (!authorization?.startsWith("Bearer ")) return fail(401, "UNAUTHENTICATED", "Войдите в кабинет");
        const photo = url.searchParams.get("photo");
        if (!photo) return fail(404, "NOT_FOUND", "Снимок не найден");

        try {
          const guide = new URL("/functions/v1/api/v1/staff-guide", apiOrigin);
          const region = url.searchParams.get("forceFunctionRegion");
          if (region) guide.searchParams.set("forceFunctionRegion", region);
          const response = await fetch(guide, { headers: { authorization }, redirect: "error", signal: AbortSignal.timeout(10000) });
          await response.body?.cancel();
          if (response.status === 401) return fail(401, "UNAUTHENTICATED", "Войдите в кабинет");
          if (response.status === 403) return fail(403, "FORBIDDEN", "Требуется доступ сотрудника");
          if (!response.ok) return fail(503, "INTERNAL", "Проверка доступа недоступна");

          const data = await staffGuideResource(photo, async name => {
            try {
              return new Response(new Uint8Array(await readFile(new URL(name + ".webp", assets))));
            } catch (reason) {
              if ((reason as NodeJS.ErrnoException).code === "ENOENT") return new Response(null, { status: 404 });
              throw reason;
            }
          });
          if (!data) return fail(404, "NOT_FOUND", "Снимок не найден");
          reply(200, data);
        } catch {
          fail(503, "INTERNAL", "Не удалось загрузить снимок");
        }
      });
    },
  };
}
