// Запуск каждого Vite-клиента с публичными параметрами только локального Supabase.
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workspace = { resident: "resident", staff: "admin" }[process.argv[2]];
if (typeof workspace !== "string") throw new Error("Выберите resident или staff");
const local = JSON.parse(execFileSync("npx", ["--yes", "supabase@2.122.0", "status", "-o", "json"], { cwd: root }));
const result = spawnSync("npm", ["run", "dev", "-w", workspace, "--", "--strictPort"], {
  cwd: root, stdio: "inherit", env: {
    ...process.env, VITE_SUPABASE_URL: "http://127.0.0.1:54321",
    VITE_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY, VITE_NATIVE_SCHEME: "",
    ADMIN_UPSTREAM_URL: "", VITE_SUPABASE_FUNCTION_REGION: "", VITE_ASSISTANT_WS_URL: "",
  },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
