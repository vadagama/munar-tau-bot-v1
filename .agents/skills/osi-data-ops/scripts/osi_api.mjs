#!/usr/bin/env node
// Единый исполнитель навыка osi-data-ops (INIT-0002).
// Токен берётся только из окружения: OSI_API_TOKEN, OSI_API_BASE.
// Чтение — GET и read-only POST; запись — только allow-list, --reason, --apply.
// Без ошибок токен не печатается и не попадает в план.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../../../..");
const API_DIR = resolve(REPO_ROOT, "source/functions/api");

// ── Allow-list ──────────────────────────────────────────────────────────────

const READ_GET = [
  /^\/v1\/meta\/(me|dictionary|cabinet-appearance|health)$/,
  /^\/v1\/audit(\/actors)?$/,
  /^\/v1\/admin\/(persons-lookup|assignments|sessions)$/,
  /^\/v1\/dashboard(\/[a-z-]+)?$/,
  /^\/v1\/requests(\/.*)?$/,
  /^\/v1\/tasks(\/.*)?$/,
  /^\/v1\/common-works(\/.*)?$/,
  /^\/v1\/job-templates(\/.*)?$/,
  /^\/v1\/job-runs\/[^/]+$/,
  /^\/v1\/visits\/[^/]+$/,
  /^\/v1\/incidents(\/.*)?$/,
  /^\/v1\/emergency-signals(\/.*)?$/,
  /^\/v1\/duty-shifts$/,
  /^\/v1\/emergency\/contact$/,
  /^\/v1\/documents(\/.*)?$/,
  /^\/v1\/financial-rules(\/.*)?$/,
  /^\/v1\/financial-obligations(\/.*)?$/,
  /^\/v1\/publications(\/.*)?$/,
  /^\/v1\/polls(\/.*)?$/,
  /^\/v1\/initiatives(\/.*)?$/,
  /^\/v1\/initiative-comments\/[^/]+$/,
  /^\/v1\/moderation(\/.*)?$/,
  /^\/v1\/reports(\/.*)?$/,
  /^\/v1\/access-applications(\/.*)?$/,
  /^\/v1\/registrations(\/.*)?$/,
  /^\/v1\/registry(\/.*)?$/,
  /^\/v1\/notifications\/(failures|preferences)$/,
  /^\/v1\/templates(\/.*)?$/,
  /^\/v1\/assistant\/(settings|settings\/me|usage|usage\/history)$/,
  /^\/v1\/emulation\/persons$/,
  /^\/v1\/staff(\/.*)?$/,
  /^\/v1\/file-policy$/,
  /^\/v1\/request-categories(\/.*)?$/,
  /^\/v1\/files\/[^/]+\/url$/,
];

const READ_POST = [
  /^\/v1\/requests\/search$/,
  /^\/v1\/requests\/staff\/search$/,
  /^\/v1\/dashboard\/requests$/,
];

const WRITE = {
  POST: [
    /^\/v1\/requests(\/.*)?$/,
    /^\/v1\/tasks(\/.*)?$/,
    /^\/v1\/visits$/,
    /^\/v1\/common-works(\/.*)?$/,
    /^\/v1\/job-templates(\/.*)?$/,
    /^\/v1\/job-runs\/[^/]+\/retry$/,
    /^\/v1\/task-problems\/[^/]+\/link$/,
    /^\/v1\/incidents(\/.*)?$/,
    /^\/v1\/emergency-signals(\/.*)?$/,
    /^\/v1\/duty-shifts(\/.*)?$/,
    /^\/v1\/documents(\/.*)?$/,
    /^\/v1\/financial-rules(\/.*)?$/,
    /^\/v1\/financial-obligations(\/.*)?$/,
    /^\/v1\/publications(\/.*)?$/,
    /^\/v1\/polls(\/.*)?$/,
    /^\/v1\/initiatives(\/.*)?$/,
    /^\/v1\/moderation(\/.*)?$/,
    /^\/v1\/reports(\/.*)?$/,
    /^\/v1\/access-applications(\/.*)?$/,
    /^\/v1\/registrations(\/.*)?$/,
    /^\/v1\/registry(\/.*)?$/,
    /^\/v1\/notifications\/preferences$/,
    /^\/v1\/notifications\/followups\/[^/]+\/complete$/,
    /^\/v1\/templates(\/.*)?$/,
    /^\/v1\/assistant\/(clear|runtime-token)$/,
    /^\/v1\/staff(\/.*)?$/,
    /^\/v1\/request-categories(\/.*)?$/,
    /^\/v1\/files(\/.*)?$/,
    /^\/v1\/admin\/(assignments|persons-lookup|sessions)(\/.*)?$/,
  ],
  PATCH: [
    /^\/v1\/requests(\/.*)?$/,
    /^\/v1\/tasks(\/.*)?$/,
    /^\/v1\/visits\/[^/]+$/,
    /^\/v1\/common-works(\/.*)?$/,
    /^\/v1\/job-templates(\/.*)?$/,
    /^\/v1\/incidents(\/.*)?$/,
    /^\/v1\/documents(\/.*)?$/,
    /^\/v1\/financial-rules(\/.*)?$/,
    /^\/v1\/financial-obligations(\/.*)?$/,
    /^\/v1\/publications(\/.*)?$/,
    /^\/v1\/polls(\/.*)?$/,
    /^\/v1\/initiatives(\/.*)?$/,
    /^\/v1\/access-applications(\/.*)?$/,
    /^\/v1\/registrations(\/.*)?$/,
    /^\/v1\/registry(\/.*)?$/,
    /^\/v1\/file-policy$/,
    /^\/v1\/request-categories(\/.*)?$/,
    /^\/v1\/staff(\/.*)?$/,
    /^\/v1\/admin\/assignments\/[^/]+$/,
  ],
  PUT: [
    /^\/v1\/assistant\/settings$/,
    /^\/v1\/settings\/cabinet-appearance$/,
    /^\/v1\/access-applications(\/.*)?$/,
  ],
  DELETE: [
    /^\/v1\/requests\/[^/]+\/(draft|participants\/[^/]+)$/,
    /^\/v1\/initiatives\/[^/]+\/support$/,
    /^\/v1\/access-applications\/variants\/[^/]+$/,
    /^\/v1\/registry\/(buildings|premises|phases)\/[^/]+$/,
    /^\/v1\/tasks\/[^/]+\/report-files\/[^/]+$/,
  ],
};

// Вне области навыка (кабинет жителя и эмуляция); check не считает их ошибкой.
const OUT_OF_SCOPE = [/^\/v1\/resident\//, /^\/v1\/emulation\//];

const ALL_WRITE_PATTERNS = Object.values(WRITE).flat();
const ALL_PATTERNS = [...READ_GET, ...READ_POST, ...ALL_WRITE_PATTERNS];

// ── CLI helpers ─────────────────────────────────────────────────────────────

function parseArgs(tokens) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const name = token.slice(2);
    const next = tokens[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[name] = true;
    } else {
      if (flags[name] === undefined) flags[name] = next;
      else if (Array.isArray(flags[name])) flags[name].push(next);
      else flags[name] = [flags[name], next];
      i++;
    }
  }
  return { positional, flags };
}

const matches = (patterns, path) => patterns.some((pattern) => pattern.test(path));

function normalizePath(path) {
  if (typeof path !== "string" || !path.startsWith("/v1/")) {
    throw new Error("Путь должен начинаться с /v1/");
  }
  if (path.includes("..") || path.includes("//")) throw new Error("Недопустимый путь");
  return path;
}

function fail(code, message, status) {
  const error = { code, message };
  if (status !== undefined) error.status = status;
  console.log(JSON.stringify({ ok: false, error }, null, 2));
  process.exit(1);
}

function envConfig() {
  const base = (process.env.OSI_API_BASE ?? "").trim().replace(/\/+$/, "");
  const token = (process.env.OSI_API_TOKEN ?? "").trim();
  if (!base) fail("CONFIG", "OSI_API_BASE не задан в окружении");
  if (!token) fail("CONFIG", "OSI_API_TOKEN не задан в окружении");
  return { base, token };
}

function buildUrl(base, path, query) {
  const url = new URL(base + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, String(item));
      else url.searchParams.append(key, String(value));
    }
  }
  return url;
}

async function callApi({ method, path, body, idempotencyKey, query }) {
  const { base, token } = envConfig();
  const url = buildUrl(base, path, query);
  const headers = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  if (body !== undefined && method !== "GET" && method !== "DELETE") {
    headers["content-type"] = "application/json";
  }
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined && method !== "GET" && method !== "DELETE"
        ? JSON.stringify(body)
        : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    fail("NETWORK", error instanceof Error ? error.message : String(error));
  }
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { text: text.slice(0, 4000) };
  }
  if (!response.ok) {
    fail("HTTP_ERROR", data?.error ?? data ?? response.statusText, response.status);
  }
  return data;
}

function readBodyFile(file) {
  if (!file) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON-файл должен содержать объект");
    }
    return parsed;
  } catch (error) {
    fail("BAD_BODY", error instanceof Error ? error.message : String(error));
  }
}

function queryFrom(flags) {
  const query = {};
  if (flags.query !== undefined) {
    const pairs = Array.isArray(flags.query) ? flags.query : [flags.query];
    for (const pair of pairs) {
      const eq = String(pair).indexOf("=");
      if (eq === -1) query[String(pair)] = "";
      else query[String(pair).slice(0, eq)] = String(pair).slice(eq + 1);
    }
  }
  if (flags.limit !== undefined) query.limit = flags.limit;
  return Object.keys(query).length ? query : undefined;
}

function recursivelyList(dir) {
  const result = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) result.push(...recursivelyList(full));
    else if (name.endsWith(".ts")) result.push(full);
  }
  return result;
}

// ── Commands ────────────────────────────────────────────────────────────────

async function cmdWhoami() {
  const data = await callApi({ method: "GET", path: "/v1/meta/me" });
  console.log(JSON.stringify({ ok: true, status: 200, data }, null, 2));
}

async function cmdGet(args) {
  const { positional, flags } = parseArgs(args);
  const path = normalizePath(positional[0]);
  if (!matches(READ_GET, path)) fail("NOT_ALLOWED", `GET ${path} не входит в allow-list чтения`);
  const data = await callApi({ method: "GET", path, query: queryFrom(flags) });
  console.log(JSON.stringify({ ok: true, status: 200, data }, null, 2));
}

async function cmdSearch(args) {
  const { positional, flags } = parseArgs(args);
  const path = normalizePath(positional[0]);
  if (!matches(READ_POST, path)) fail("NOT_ALLOWED", `POST ${path} не входит в allow-list read-only поиска`);
  const body = readBodyFile(flags.file);
  const data = await callApi({ method: "POST", path, body });
  console.log(JSON.stringify({ ok: true, status: 200, data }, null, 2));
}

async function cmdWrite(args) {
  const { positional, flags } = parseArgs(args);
  const method = String(positional[0] ?? "").toUpperCase();
  const path = normalizePath(positional[1]);
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
    fail("BAD_METHOD", "Использование: write <POST|PATCH|PUT|DELETE> <path> --file <json> --reason <текст> [--apply]");
  }
  if (!matches(WRITE[method], path)) {
    fail("NOT_ALLOWED", `${method} ${path} не входит в allow-list записи`);
  }
  const reason = typeof flags.reason === "string" ? flags.reason.trim() : "";
  if (!reason) fail("REASON_REQUIRED", "Для изменения или удаления записи нужен --reason");
  const body = readBodyFile(flags.file);
  const idempotencyKey = typeof flags["idempotency-key"] === "string"
    ? flags["idempotency-key"]
    : randomUUID();

  const plan = {
    dry_run: !flags.apply,
    method,
    path,
    reason,
    headers: { "Idempotency-Key": idempotencyKey },
    body,
  };

  if (!flags.apply) {
    console.log(JSON.stringify({ ok: true, plan, note: "Без --apply ничего не изменено" }, null, 2));
    return;
  }

  const data = await callApi({ method, path, body, idempotencyKey });
  console.log(JSON.stringify({
    ok: true,
    status: 200,
    data,
    applied: { method, path, idempotency_key: idempotencyKey, reason },
  }, null, 2));
}

function cmdCheck() {
  let files;
  try {
    files = recursivelyList(API_DIR);
  } catch (error) {
    fail("CHECK_FAILED", `Не удалось прочитать ${API_DIR}: ${error instanceof Error ? error.message : error}`);
  }
  const routes = new Set();
  const routeRegex = /\/v1\/[A-Za-z0-9_:\-\/]+/g;
  for (const file of files) {
    if (file.endsWith(".test.ts")) continue;
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(routeRegex)) routes.add(match[0]);
  }
  const sorted = [...routes].sort();
  const outOfScope = [];
  const uncovered = [];
  for (const path of sorted) {
    if (path.endsWith("/")) continue;
    if (matches(ALL_PATTERNS, path)) continue;
    if (matches(OUT_OF_SCOPE, path)) outOfScope.push(path);
    else uncovered.push(path);
  }
  const ok = uncovered.length === 0;
  console.log(JSON.stringify({
    ok,
    routes_found: sorted.length,
    allowlist_patterns: ALL_PATTERNS.length,
    out_of_scope: outOfScope.length,
    uncovered,
  }, null, 2));
  if (!ok) process.exitCode = 1;
}

// ── Entrypoint ──────────────────────────────────────────────────────────────

const [command, ...rest] = process.argv.slice(2);

try {
  if (command === "whoami") await cmdWhoami();
  else if (command === "get") await cmdGet(rest);
  else if (command === "search") await cmdSearch(rest);
  else if (command === "write") await cmdWrite(rest);
  else if (command === "check") cmdCheck();
  else {
    console.log(JSON.stringify({
      ok: false,
      error: {
        code: "USAGE",
        message: "Команды: whoami | get <path> [--query k=v] [--limit n] | search <path> --file body.json | write <METHOD> <path> --file body.json --reason <текст> [--apply] | check",
      },
    }, null, 2));
    process.exitCode = 1;
  }
} catch (error) {
  fail("ERROR", error instanceof Error ? error.message : String(error));
}
