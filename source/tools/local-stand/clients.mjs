// Программный вход Vite исключает облачные .env.local из всех трёх кабинетов.
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const servers = [];
try {
  for (const [workspace, port] of [["admin", 5173], ["resident", 5174], ["worker", 5188]]) {
    const server = await createServer({
      mode: "stand",
      root: root + workspace,
      configFile: root + workspace + "/vite.config.ts",
      envDir: false,
      server: { host: "localhost", port, strictPort: true, proxy: {} },
    });
    servers.push(server);
    await server.listen();
    server.printUrls();
  }
} catch (error) {
  await Promise.all(servers.map(server => server.close()));
  throw error;
}
