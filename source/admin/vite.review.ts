import { resolve } from "node:path";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  define: { "import.meta.env.LOCAL_RULE_PREVIEW": "true" },
  optimizeDeps: { entries: ["review.html"] },
  plugins: [
    {
      name: "local-schedule-data",
      enforce: "pre",
      resolveId(id, importer) {
        if (id === "../lib/api" && importer?.endsWith("/pages/time-rules.tsx")) {
          return resolve("review-api.ts");
        }
      },
    },
    react(),
    tailwind(),
  ],
  server: { host: "127.0.0.1", port: 5198, strictPort: true },
});
