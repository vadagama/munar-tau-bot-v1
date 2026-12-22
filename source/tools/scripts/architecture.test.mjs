import { deepStrictEqual } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { test } from "node:test";
import ts from "typescript";

// Проверяем исходники приложений, включая типы, реэкспорты и import().
// Тесты жителя в admin и конфигурация локального предпросмотра не входят в сборку.
const dependencies = {
  admin: ["client", "ui", "core", "worker-prototype"],
  resident: ["client", "ui", "core"],
  worker: ["client", "ui", "core"],
  client: ["ui", "core"],
  ui: [],
  core: [],
  functions: ["core"],
  assistant: ["core"],
};

function imports(file, text) {
  if (file.endsWith(".css")) {
    return Array.from(text.matchAll(/(?:@import\s+|url\(\s*)["']?([^"'\s)]+)/g), m => m[1]);
  }
  return ts.preProcessFile(text, true, true).importedFiles.map(item => item.fileName);
}

function target(file, specifier) {
  if (specifier.startsWith("@munar/")) return specifier.split("/")[1];
  if (!specifier.startsWith(".")) return null;
  return relative(".", join(dirname(file), specifier)).split(sep)[0];
}

test("проверка распознаёт импорты типов, реэкспорты и отложенную загрузку", () => {
  const file = "resident/src/index.ts";
  const refs = imports(file, 'import type { T } from "../../admin/src/types"; export * from "@munar/client/api"; import("@munar/worker")');
  deepStrictEqual(refs.map(ref => target(file, ref)), ["admin", "client", "worker"]);
  deepStrictEqual(imports("page.css", 'url("../../admin/src/bg.jpg")'), ["../../admin/src/bg.jpg"]);
});

for (const [name, allowed] of Object.entries(dependencies)) {
  test(`границы зависимостей — ${name}`, () => {
    const root = name === "functions" ? name : join(name, "src");
    const violations = [];
    for (const entry of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!/\.(?:[cm]?[jt]sx?|css)$/.test(entry) || /\.(test|spec|integration|stories|d)\./.test(entry)) continue;
      const file = join(root, entry);
      for (const specifier of imports(file, readFileSync(file, "utf8"))) {
        const to = target(file, specifier);
        if (to && to !== name && !allowed.includes(to)) violations.push(`${file} → ${specifier}`);
      }
    }
    deepStrictEqual(violations, []);
  });
}
