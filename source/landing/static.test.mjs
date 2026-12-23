import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

const dist = new URL("dist/", import.meta.url);
const html = await readFile(new URL("index.html", dist), "utf8");
const { document } = new JSDOM(html).window;

test("кнопки входа и регистрации ведут в бот жителя", () => {
  const resident = "https://t.me/munar_tau_user_bot";
  for (const section of ["header", ".hero", "section[aria-labelledby=start-title]"]) {
    const links = [...document.querySelectorAll(section + " a")].filter(a => /Открыть.*Telegram/.test(a.textContent));
    assert.deepEqual(links.map(a => a.href), [resident], section);
  }
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/);
});

test("поддержка жителей отделена от ссылок для сотрудников ОСИ", () => {
  const support = document.querySelector("main #support");
  assert.equal(support?.querySelector("a")?.href, "https://t.me/munar_tau_tech_support");
  const staff = document.querySelector("footer nav");
  assert.equal(staff?.querySelector("h2")?.textContent, "Для сотрудников ОСИ");
  assert.deepEqual([...document.querySelectorAll("footer a")].map(a => a.href),
    ["https://t.me/munar_tau_worker_bot", "https://osi-admin.pages.dev/login"]);
});

test("лендинг объясняет вход в кабинет и регистрацию без обязательной привязки помещения", () => {
  const steps = document.querySelector("section[aria-labelledby=start-title] ol");
  assert.match(steps.textContent, /Открыть\s+приложение/);
  assert.doesNotMatch(steps.textContent, /квартир|помещени/i);
  assert.match(document.querySelector("#how").textContent, /«Обращения»\s*→\s*«Новое\s+обращение»/);
  const faq = document.querySelector("#questions");
  assert.equal(faq.querySelectorAll("details > summary").length, 6);
  assert.match(faq.textContent, /Другое\s+место/);
  assert.match(faq.textContent, /Вернуть на\s+доработку/);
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
