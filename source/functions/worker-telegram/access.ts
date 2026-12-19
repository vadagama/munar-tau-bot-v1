import type { Actor } from "../../core/src/pdp/types.ts";
import { matchRoute } from "../api/handlers.ts";

const routes = new Set([
  "GET /v1/meta/me",
  "GET /v1/access-applications",
  "GET /v1/access-applications/:id",
  "POST /v1/access-applications/:id/accept",
  "POST /v1/access-applications/:id/actions",
  "GET /v1/requests",
  "GET /v1/requests/:id",
  "POST /v1/requests/:id/messages",
  "POST /v1/requests/:id/transitions",
  "GET /v1/requests/:id/task-assignees",
  "POST /v1/requests/:id/start-work",
  "GET /v1/tasks",
  "GET /v1/tasks/:id",
  "POST /v1/tasks/:id/reports",
  "POST /v1/tasks/:id/transitions",
  "POST /v1/files/upload-url",
  "POST /v1/files/:id/retry",
  "POST /v1/files/:id/upload",
  "POST /v1/files/:id/complete",
  "GET /v1/files/:id/url",
]);

export function canOpenRequests(actor: Actor) {
  return actor.assignments.some(({ role }) =>
    ["deputy", "administrator", "chairman"].includes(role)
  );
}

export function canOpenWorker(actor: Actor) {
  return actor.person.status === "active" &&
    actor.profile.isTest === actor.person.isTest &&
    actor.emulation === null && (canOpenRequests(actor) ||
      actor.assignments.some(({ role }) =>
        role === "executor" || role === "duty"
      ));
}

export function matchWorkerRoute(method: string, path: string) {
  const match = matchRoute(method, path);
  return match?.route.evaluateAs === "effective" &&
      routes.has(`${method} ${match.route.path}`)
    ? match
    : null;
}
