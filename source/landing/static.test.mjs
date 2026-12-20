import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

const dist = new URL("dist/", import.meta.url);
const html = await readFile(new URL("index.html", dist), "utf8");
const { document } = new JSDOM(html).window;

test("готовый лендинг ведёт жителя из каждого призыва к действию в бот, сотрудника — в его бот и кабинет", () => {
  const resident = "https://t.me/munar_tau_user_bot";
  for (const section of ["header", ".hero", "section[aria-labelledby=start-title]"]) {
    const links = [...document.querySelectorAll(section + " a")].filter(a => /Открыть.*Telegram/.test(a.textContent));
    assert.deepEqual(links.map(a => a.href), [resident], section);
  }
  assert.deepEqual([...document.querySelectorAll("footer a")].map(a => a.href),
    ["https://t.me/munar_tau_worker_bot", "https://osi-admin.pages.dev/login"]);
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/);
});

test("локальные ссылки лендинга и ресурсы QR-кода указывают на существующие цели", async () => {
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    if (link.hash) assert.ok(document.getElementById(link.hash.slice(1)), link.hash);
  }
  const qr = document.querySelector('img[alt*="@munar_tau_user_bot"]');
  assert.ok(qr);
  const image = await readFile(new URL(qr.getAttribute("src"), dist), "utf8");
  assert.match(image, /<svg\b/);
});
