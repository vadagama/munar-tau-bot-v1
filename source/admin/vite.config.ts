import { staffGuidePreview } from "./staff-guide-preview";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Статика кабинета: сборка в dist/ и раздача с Cloudflare Pages (ADR-002),
// SPA-fallback на index.html выполняет платформа. Без серверных функций.
//
// Локальная интеграция с облачным бэкендом: задайте ADMIN_UPSTREAM_URL = адрес
// Supabase-проекта (в admin/.env.local или в окружении) и VITE_SUPABASE_URL =
// http://localhost:5173 — тогда dev-сервер проксирует /auth/v1 и /functions/v1
// на прод: браузер ходит на свой origin, и CORS не возникает (функция api
// знает только origin кабинета из секрета CABINET_ORIGIN). strictPort не даёт
// Vite уйти на соседний порт и разорвать пару с VITE_SUPABASE_URL.
export default defineConfig(({ mode, command, isPreview }) => {
  const configured = mode === "stand" ? undefined : loadEnv(mode, process.cwd(), "ADMIN_").ADMIN_UPSTREAM_URL
    ?? process.env.ADMIN_UPSTREAM_URL;
  const upstream = configured?.trim().replace(/\/$/, "");
  const previewOrigin = command === "serve" && !isPreview && process.env.ADMIN_LOCAL_GUIDE_PREVIEW === "1"
    ? upstream || process.env.VITE_SUPABASE_URL || loadEnv(mode, process.cwd(), "VITE_").VITE_SUPABASE_URL
    : undefined;
  const proxy = upstream
    ? {
        "/auth/v1": { target: upstream, changeOrigin: true },
        "/functions/v1": { target: upstream, changeOrigin: true },
      }
    : undefined;
  return {
    // Кабинет и адаптер Refine должны читать один контекст Router.
    resolve: { dedupe: ["react-router"] },
    plugins: [react(), tailwind(), ...(previewOrigin ? [staffGuidePreview(previewOrigin)] : [])],
    define: {
      "import.meta.env.VITE_LOCAL_GUIDE_PREVIEW": JSON.stringify(previewOrigin ? "true" : "false"),
      "import.meta.env.VITE_LOCAL_API_PROXY": JSON.stringify(command === "serve" && !isPreview && upstream ? "true" : "false"),
    },
    server: {
      fs: { deny: [".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", ".yarnrc.yml", "**/.git/**", "**/staff-guide/assets/**"] },
      ...(proxy ? { strictPort: true, proxy } : {}),
    },
    ...(proxy ? { preview: { proxy } } : {}),
  };
});
