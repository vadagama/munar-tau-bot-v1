import type { Route, RouteContext } from "./handlers.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { favoriteRoute, favoriteTypes, type FavoriteType } from "../../core/src/domains/resident-favorites/model.ts";
import { changeFavorite, favoriteId, getFavorite, listFavorites } from "../../core/src/domains/resident-favorites/service.ts";

function type(value: string | null | undefined): FavoriteType {
  const kind = favoriteTypes.find(candidate => candidate === value);
  if (!kind) throw new ApiError("VALIDATION_FAILED");
  return kind;
}

function item(ctx: RouteContext) {
  return [type(ctx.params.type), favoriteId(ctx.params.source_id ?? "")] as const;
}

function route(method: Route["method"], suffix: string, handler: (ctx: RouteContext) => Promise<unknown>): Route {
  return {
    method, path: favoriteRoute + suffix, evaluateAs: "effective", action: "access_application.use",
    async handler(ctx) { return { body: await handler(ctx) }; },
  };
}

const detail = "/:type/:source_id";
export const FAVORITE_ROUTES: Route[] = [
  route("GET", "", ctx => listFavorites(ctx.deps.db, ctx.actor,
    type(ctx.url.searchParams.get("type")), ctx.url.searchParams.get("cursor"))),
  route("GET", detail, ctx => getFavorite(ctx.deps.db, ctx.actor, ...item(ctx), ctx.url.searchParams.get("view") === "form")),
  route("PUT", detail, ctx => {
    if (Object.keys(ctx.body).length) throw new ApiError("VALIDATION_FAILED");
    return changeFavorite(ctx.deps.db, ctx.actor, ...item(ctx), true, ctx.request.headers.get("idempotency-key"));
  }),
  route("DELETE", detail, ctx => changeFavorite(ctx.deps.db, ctx.actor, ...item(ctx), false, ctx.request.headers.get("idempotency-key"))),
];
