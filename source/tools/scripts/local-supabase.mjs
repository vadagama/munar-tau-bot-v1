// Локальная конфигурация разрешает импорты через реальные пути host bind mounts.
import { mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workdir = path.join(root, ".local-stack");
const configDir = path.join(workdir, "supabase");
const commands = { start: ["start"], stop: ["stop"], serve: ["functions", "serve"], status: ["status"] };
const action = process.argv[2];
if (!Object.hasOwn(commands, action)) {
  throw new Error("Выберите start, stop, serve или status");
}
mkdirSync(configDir, { recursive: true });
for (const [name, target] of Object.entries({
  migrations: "../../db/migrations", "seed.sql": "../../db/seed/identity_dev.sql", functions: "../../functions",
})) {
  if (!existsSync(path.join(configDir, name))) symlinkSync(target, path.join(configDir, name));
}
const config = readFileSync(path.join(root, "supabase/config.toml"), "utf8").replaceAll(
  'entrypoint = "./functions/',
  'import_map = "../../deno.json"\nstatic_files = ["../../core/src/domains/registry/exceljs-document.d.ts"]\nentrypoint = "../../functions/',
);
const secretFile = path.join(workdir, "jobs-secret");
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
const localEnv = { ...process.env, MUNAR_LOCAL_JOBS_SECRET: readFileSync(secretFile, "utf8") };
const redirects = [
  "http://localhost:5173", "http://localhost:5174",
  "kz.munartau.staff://auth/callback", "kz.munartau.resident://auth/callback",
];
writeFileSync(path.join(configDir, "config.toml"), config +
  '\n[auth]\nsite_url = "http://localhost:5173"\nadditional_redirect_urls = ' + JSON.stringify(redirects) +
  '\n[edge_runtime.secrets]\nX_JOBS_SECRET = "env(MUNAR_LOCAL_JOBS_SECRET)"\n');
const network = "munar-local-loopback";
if (action === "start") {
  const option = "com.docker.network.bridge.host_binding_ipv4";
  const inspect = spawnSync("docker", ["network", "inspect", network], { encoding: "utf8" });
  if (inspect.error) throw inspect.error;
  if (inspect.status === 0) {
    if (JSON.parse(inspect.stdout)[0].Options?.[option] !== "127.0.0.1")
      throw new Error("Сеть локального стенда должна публиковать порты на 127.0.0.1");
  } else {
    const create = spawnSync("docker", ["network", "create", "--opt", option + "=127.0.0.1", network], { stdio: "inherit" });
    if (create.status !== 0) throw new Error("Не удалось создать локальную Docker-сеть");
  }
}
const networkArgs = action === "start" || action === "serve" ? ["--network-id", network] : [];
const result = spawnSync("npx", ["--yes", "supabase@2.122.0", ...commands[action], ...networkArgs, "--workdir", workdir], {
  cwd: root, stdio: "inherit", env: localEnv,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
if (action === "start" && result.status === 0) {
  // В CLI 2.122 dev-runtime подключается к БД по сетевому алиасу db.
  const serve = spawnSync("npx", ["--yes", "supabase@2.122.0", "functions", "serve",
    ...networkArgs, "--workdir", workdir], { cwd: root, stdio: "inherit", env: localEnv });
  if (serve.error) throw serve.error;
  process.exitCode = serve.status ?? 1;
}
