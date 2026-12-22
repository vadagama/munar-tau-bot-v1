#!/usr/bin/env node
// Переключатель среды ОСИ: облако (Supabase Cloud + Cloudflare) или локальный
// тестовый стенд (Supabase CLI в Docker OrbStack + localhost).
//
// Единственный источник режима — первая строка файла environment.mode в корне
// репозитория. Агенты читают её до первой команды (AGENTS.md, «Режим среды»);
// порядок действий — docs/guides/environments.md.
//
// Использование (из source/):
//   node tools/scripts/environment-mode.mjs show
//   node tools/scripts/environment-mode.mjs switch local
//   node tools/scripts/environment-mode.mjs switch cloud
//   node tools/scripts/environment-mode.mjs check
// или npm run env:show / env:switch -- local / env:check.
//
// Секреты не печатает: из .env.local читаются только нужные для проверки ключи,
// значения-секреты не выводятся, TEST_DATABASE_URL показывается без учётных
// данных.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(scriptDir, "../../..");
export const MODE_FILE = resolve(REPO_ROOT, "environment.mode");
export const MODES = ["cloud", "local"];

export const PROFILES = {
  cloud: {
    label: "облако (Supabase Cloud + Cloudflare)",
    supabase: "Supabase Cloud: демонстрационный стенд Frankfurt (eu-central-1); Sydney — только тестовая БД",
    functions: "развёрнутые Edge Functions: /functions/v1/<имя>",
    staticHosting: "Cloudflare Pages: osi-admin, osi-resident, osi-worker, munar-tau-residents",
    storage: "Cloudflare R2 (FILE_STORAGE_BACKEND=r2, ADR-025) или Supabase Storage по ADR-003",
    assistant: "Cloudflare Worker munar-assistant",
    testDatabase: "Sydney fuwsmewtmxmzttwkbdex (session pooler 5432) в TEST_DATABASE_URL",
    adapters: "native build.py остаётся облачным: сборка требует HTTPS-origin",
  },
  local: {
    label: "локально (OrbStack + localhost)",
    supabase: "Supabase CLI в Docker OrbStack: API http://127.0.0.1:54321, БД 127.0.0.1:54322, Studio http://127.0.0.1:54323, Inbucket http://127.0.0.1:54324",
    functions: "локальный runtime функций (supabase functions serve или Deno.serve), VITE_SUPABASE_FUNCTION_REGION пустой",
    staticHosting: "Vite на localhost: admin 5173, resident 5174, worker 5188; лендинг http://127.0.0.1:4174",
    storage: "Supabase Storage локального стека (FILE_STORAGE_BACKEND=supabase)",
    assistant: "wrangler dev на 127.0.0.1:8787; VITE_ASSISTANT_WS_URL=ws://127.0.0.1:8787",
    testDatabase: "локальная БД postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    adapters: "нативные HTTPS-сборки не собираются: source/native/build.py требует HTTPS-origin",
  },
};

/** Первая непустая строка файла режима; допустимы только cloud и local. */
export function parseMode(raw) {
  const value = String(raw ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== "") ?? "";
  if (!MODES.includes(value)) {
    throw new Error(
      `Некорректное значение в environment.mode: «${value}». Допустимо: ${MODES.join(", ")} (одна строка).`,
    );
  }
  return value;
}

export function readMode(file = MODE_FILE) {
  if (!existsSync(file)) {
    throw new Error(
      `Файл ${file} не найден. Создайте его с единственной строкой cloud или local (см. docs/guides/environments.md).`,
    );
  }
  return parseMode(readFileSync(file, "utf8"));
}

export function writeMode(mode, file = MODE_FILE) {
  if (!MODES.includes(mode)) {
    throw new Error(`Неизвестный режим: ${mode}. Допустимо: ${MODES.join(", ")}.`);
  }
  writeFileSync(file, `${mode}\n`, "utf8");
  return mode;
}

function readDotEnv(file) {
  const map = new Map();
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key !== "") map.set(key, value);
  }
  return map;
}

/** Классификация URL без вывода учётных данных. */
function classifyUrl(value) {
  const raw = (value ?? "").trim();
  if (raw === "") return { kind: "missing", display: "не задан" };
  try {
    const url = new URL(raw);
    const host = url.hostname;
    const localHost = host === "127.0.0.1" || host === "localhost";
    const port = url.port;
    const kind = localHost && port === "54321"
      ? "local-supabase"
      : localHost
        ? "local-dev"
        : host.endsWith(".supabase.co")
          ? "cloud"
          : "other";
    return { kind, display: `${url.protocol}//${url.host}` };
  } catch {
    return { kind: "invalid", display: "некорректный URL" };
  }
}

function classifyDbUrl(value) {
  const raw = (value ?? "").trim();
  if (raw === "") return { kind: "missing", display: "не задан" };
  try {
    const url = new URL(raw);
    const host = url.hostname;
    const localHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
    const kind = localHost ? "local" : host.endsWith(".supabase.co") || host.endsWith(".supabase.com") ? "cloud" : "other";
    return { kind, display: host + (url.port ? `:${url.port}` : "") };
  } catch {
    return { kind: "invalid", display: "некорректный URL" };
  }
}

/** Проверка согласованности режима и несекретных параметров окружения. */
export function inspect(mode) {
  const problems = [];
  const warnings = [];
  const adminEnvPath = resolve(REPO_ROOT, "source/admin/.env.local");
  const serverEnvPath = resolve(REPO_ROOT, "source/.env.local");
  const adminEnv = readDotEnv(adminEnvPath);
  const serverEnv = readDotEnv(serverEnvPath);

  if (!existsSync(adminEnvPath)) {
    warnings.push(
      `не найден source/admin/.env.local — клиенты будут в режиме заглушки (создайте по docs/guides/environments.md)`,
    );
  } else {
    const supabaseUrl = classifyUrl(adminEnv.get("VITE_SUPABASE_URL"));
    const upstream = classifyUrl(adminEnv.get("ADMIN_UPSTREAM_URL"));
    const region = (adminEnv.get("VITE_SUPABASE_FUNCTION_REGION") ?? "").trim();
    const hasKey = (adminEnv.get("VITE_SUPABASE_PUBLISHABLE_KEY") ?? "").trim() !== "";

    if (mode === "local") {
      if (supabaseUrl.kind === "cloud") {
        problems.push(
          `source/admin/.env.local: VITE_SUPABASE_URL указывает на облако (${supabaseUrl.display}), а режим local — нужен http://127.0.0.1:54321`,
        );
      } else if (supabaseUrl.kind === "local-dev") {
        problems.push(
          `source/admin/.env.local: VITE_SUPABASE_URL указывает на Vite-прокси (${supabaseUrl.display}); в режиме local нужен http://127.0.0.1:54321`,
        );
      } else if (supabaseUrl.kind === "missing") {
        problems.push("source/admin/.env.local: не задан VITE_SUPABASE_URL (нужен http://127.0.0.1:54321)");
      }
      if (region !== "") {
        warnings.push(
          "source/admin/.env.local: VITE_SUPABASE_FUNCTION_REGION должен быть пустым в режиме local (ADR-005)",
        );
      }
      if (adminEnv.get("ADMIN_UPSTREAM_URL")) {
        warnings.push("source/admin/.env.local: ADMIN_UPSTREAM_URL не нужен в режиме local — уберите прокси на облако");
      }
      if (!hasKey) {
        warnings.push(
          "source/admin/.env.local: не задан VITE_SUPABASE_PUBLISHABLE_KEY (локальный ключ из supabase status -o env)",
        );
      }
    } else {
      if (supabaseUrl.kind === "local-supabase") {
        problems.push(
          `source/admin/.env.local: VITE_SUPABASE_URL указывает на локальный Supabase (${supabaseUrl.display}), а режим cloud`,
        );
      } else if (supabaseUrl.kind === "local-dev" && upstream.kind !== "cloud") {
        problems.push(
          "source/admin/.env.local: VITE_SUPABASE_URL указывает на Vite-прокси без ADMIN_UPSTREAM_URL облака",
        );
      } else if (supabaseUrl.kind === "missing") {
        warnings.push("source/admin/.env.local: не задан VITE_SUPABASE_URL — клиенты будут в режиме заглушки");
      }
      if (supabaseUrl.kind === "cloud" && region === "") {
        warnings.push(
          "source/admin/.env.local: VITE_SUPABASE_FUNCTION_REGION пуст; для стенда Frankfurt нужно eu-central-1 (ADR-005)",
        );
      }
      if (!hasKey) {
        warnings.push("source/admin/.env.local: не задан VITE_SUPABASE_PUBLISHABLE_KEY");
      }
    }

    if (adminEnv.get("VITE_SUPABASE_URL") && supabaseUrl.kind === "other") {
      warnings.push(
        `source/admin/.env.local: VITE_SUPABASE_URL имеет нестандартный хост (${supabaseUrl.display}) — проверьте, что это нужный контур`,
      );
    }
  }

  if (!existsSync(serverEnvPath)) {
    warnings.push(
      "не найден source/.env.local — серверные скрипты и интеграционные тесты недоступны (шаблон: tools/scripts/env.example.txt)",
    );
  } else {
    const testDb = classifyDbUrl(serverEnv.get("TEST_DATABASE_URL"));
    if (mode === "local") {
      if (testDb.kind === "cloud") {
        problems.push(
          `source/.env.local: TEST_DATABASE_URL указывает на облако (${testDb.display}), а режим local — нужна локальная БД 127.0.0.1:54322`,
        );
      } else if (testDb.kind === "missing") {
        warnings.push(
          "source/.env.local: TEST_DATABASE_URL не задан (для локальных интеграционных тестов: postgresql://postgres:postgres@127.0.0.1:54322/postgres)",
        );
      }
      if ((serverEnv.get("FILE_STORAGE_BACKEND") ?? "supabase").trim() === "r2") {
        warnings.push("source/.env.local: FILE_STORAGE_BACKEND=r2 — в локальном режиме нужно supabase");
      }
    } else {
      if (testDb.kind === "local") {
        warnings.push(
          "source/.env.local: TEST_DATABASE_URL указывает на локальную БД, а режим cloud — для облачных тестов нужен Sydney",
        );
      } else if (testDb.kind === "missing") {
        warnings.push("source/.env.local: TEST_DATABASE_URL не задан — интеграционные тесты будут пропущены");
      }
      for (const key of ["SUPABASE_PROJECT_ID", "SUPABASE_ACCESS_TOKEN"]) {
        if ((serverEnv.get(key) ?? "").trim() === "") {
          warnings.push(`source/.env.local: не задан ${key} — CLI-команды Supabase недоступны`);
        }
      }
    }
  }

  return { mode, problems, warnings };
}

async function checkLocalStack() {
  const docker = spawnSync("docker", ["info"], { stdio: "ignore", timeout: 5000 });
  let api = null;
  try {
    const response = await fetch("http://127.0.0.1:54321/auth/v1/health", {
      signal: AbortSignal.timeout(1500),
    });
    api = { reachable: true, status: response.status };
  } catch {
    api = { reachable: false, status: null };
  }
  return {
    docker: docker.status === 0,
    api,
  };
}

function printShow(mode) {
  const profile = PROFILES[mode];
  console.log(`Режим среды: ${mode} — ${profile.label}`);
  console.log(`Файл переключателя: ${MODE_FILE}`);
  console.log("");
  console.log(`Supabase: ${profile.supabase}`);
  console.log(`Функции: ${profile.functions}`);
  console.log(`Статика: ${profile.staticHosting}`);
  console.log(`Файлы: ${profile.storage}`);
  console.log(`AI-ассистент: ${profile.assistant}`);
  console.log(`Тестовая БД: ${profile.testDatabase}`);
  console.log(`Нативные сборки: ${profile.adapters}`);
  console.log("");
  console.log("Переключение: измените одну строку в environment.mode или выполните из source/:");
  console.log("  npm run env:switch -- cloud");
  console.log("  npm run env:switch -- local");
  console.log("Проверка согласованности: npm run env:check");
  console.log("Порядок действий: docs/guides/environments.md");
}

function printSwitch(mode) {
  const profile = PROFILES[mode];
  console.log(`Режим среды переключён на: ${mode} — ${profile.label}`);
  console.log("Секреты и .env.local не изменялись: приведите их к выбранному контуру вручную или по навыку switch-environment.");
  if (mode === "local") {
    console.log("Дальше (см. docs/guides/environments.md, «Режим local»):");
    console.log("  1. Запустите OrbStack и локальный Supabase: из source/supabase выполните npx --yes supabase@^2 start");
    console.log("  2. При необходимости примените миграции и сид: npx --yes supabase@^2 db reset (только локальная БД)");
    console.log("  3. Получите публичный ключ и адреса: npx --yes supabase@^2 status -o env");
    console.log("  4. В source/admin/.env.local: VITE_SUPABASE_URL=http://127.0.0.1:54321, VITE_SUPABASE_FUNCTION_REGION пустой");
    console.log("  5. Проверьте: npm run env:check; в локальном режиме ничего не деплоится");
  } else {
    console.log("Дальше (см. docs/guides/environments.md, «Режим cloud»):");
    console.log("  1. Верните облачные значения в source/admin/.env.local (VITE_SUPABASE_URL, ключ, VITE_SUPABASE_FUNCTION_REGION=eu-central-1 для стенда)");
    console.log("  2. Верните облачные значения/секреты в source/.env.local; TEST_DATABASE_URL — только Sydney");
    console.log("  3. Проверьте: npm run env:check; деплой — только по явному подтверждению (навык service-release)");
  }
}

function printCheck(mode, result, localStack) {
  console.log(`Режим среды: ${mode} — ${PROFILES[mode].label}`);
  if (localStack) {
    console.log("");
    console.log(`OrbStack/Docker: ${localStack.docker ? "доступен" : "недоступен (запустите OrbStack: orb start)"}`);
    console.log(
      `Локальный Supabase (127.0.0.1:54321): ${
        localStack.api.reachable ? `отвечает (HTTP ${localStack.api.status})` : "не отвечает (запустите: cd source/supabase && npx --yes supabase@^2 start)"
      }`,
    );
  }
  console.log("");
  if (result.problems.length === 0 && result.warnings.length === 0) {
    console.log("Проблем и предупреждений нет.");
    return;
  }
  if (result.problems.length > 0) {
    console.log("Проблемы:");
    for (const item of result.problems) console.log(`  ✗ ${item}`);
  }
  if (result.warnings.length > 0) {
    console.log("Предупреждения:");
    for (const item of result.warnings) console.log(`  ⚠ ${item}`);
  }
}

function usage() {
  console.log("Использование: node tools/scripts/environment-mode.mjs <show|switch <cloud|local>|check> [--json]");
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const positional = args.filter((arg) => arg !== "--json");
  const command = positional[0] ?? "show";

  if (command === "show") {
    const mode = readMode();
    if (json) {
      console.log(JSON.stringify({ mode, profile: PROFILES[mode], file: MODE_FILE }, null, 2));
    } else {
      printShow(mode);
    }
    return;
  }

  if (command === "switch") {
    const target = positional[1];
    if (!target || !MODES.includes(target)) {
      usage();
      process.exitCode = 2;
      return;
    }
    const previous = readMode();
    writeMode(target);
    if (json) {
      console.log(JSON.stringify({ previous, mode: target, profile: PROFILES[target] }, null, 2));
    } else {
      if (previous !== target) console.log(`Было: ${previous}.`);
      printSwitch(target);
    }
    return;
  }

  if (command === "check") {
    const mode = readMode();
    const result = inspect(mode);
    const localStack = mode === "local" ? await checkLocalStack() : null;
    if (json) {
      console.log(JSON.stringify({ ...result, localStack }, null, 2));
    } else {
      printCheck(mode, result, localStack);
    }
    if (result.problems.length > 0) process.exitCode = 1;
    return;
  }

  usage();
  process.exitCode = 2;
}

const invoked = process.argv[1] ? resolve(process.argv[1]) : "";
if (invoked === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[environment-mode] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
