import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import tailwind from "@tailwindcss/vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TelegramCta } from "./telegram-cta.tsx";
import QRCode from "qrcode";

// Ссылка и QR берутся из одного источника; окружение и секреты не читаются.
const botUrl = "https://t.me/munar_tau_user_bot";
const supportUrl = "https://t.me/munar_tau_tech_support";
// Бот сотрудников в футере: ссылка дважды пропадала из продакшена — жила только
// в рабочей копии или на боковой ветке, а Pages собирает лендинг из закоммиченного
// main. Проверка ниже роняет сборку, если обязательных ссылок снова нет.
const workerBotUrl = "https://t.me/munar_tau_worker_bot";
const requiredLinks = [botUrl, workerBotUrl, supportUrl];
const root = new URL("./", import.meta.url);
const dist = new URL("dist/", root);
// Vite compiles only CSS and copies the static assets, including the CSP headers.
await build({
  root: fileURLToPath(root),
  base: "./",
  configFile: false,
  envDir: false,
  plugins: [tailwind()],
  build: {
    rollupOptions: {
      input: fileURLToPath(new URL("styles.css", root)),
      output: { assetFileNames: "[name][extname]" },
    },
  },
});
function renderCta(placement) {
  const href = placement === "support" ? supportUrl : botUrl;
  return renderToStaticMarkup(createElement(TelegramCta, { href, placement }));
}
const html = await readFile(new URL("index.html", root), "utf8");
const built = html.replaceAll("{{BOT_URL}}", botUrl)
  .replace("{{CTA_HEADER}}", renderCta("header"))
  .replace("{{CTA_HERO}}", renderCta("hero"))
  .replace("{{CTA_REGISTRATION}}", renderCta("registration"))
  .replace("{{CTA_SUPPORT}}", renderCta("support"));
await writeFile(new URL("index.html", dist), built);
for (const link of requiredLinks) {
  if (!built.includes(link)) {
    throw new Error(`В собранном лендинге нет обязательной ссылки ${link} — проверьте index.html`);
  }
}
await writeFile(new URL("telegram-qr.svg", dist), await QRCode.toString(botUrl, {
  type: "svg", errorCorrectionLevel: "M", margin: 4,
  color: { dark: "#244c43", light: "#ffffff" },
}));
console.log("Лендинг собран: landing/dist");
