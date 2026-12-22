import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL(".", import.meta.url));

// В ядре относительные импорты с расширением .ts. Типы и динамические
// импорты не создают статических зависимостей при загрузке модуля.
function runtimeImports(file: string) {
  const source = ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest);
  const paths: string[] = [];
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    const spec = node.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith(".")) continue;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.isTypeOnly) continue;
      const names = clause?.namedBindings;
      if (!clause?.name && names && ts.isNamedImports(names) &&
          names.elements.length && names.elements.every(n => n.isTypeOnly)) continue;
    } else if (node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) &&
        node.exportClause.elements.length && node.exportClause.elements.every(n => n.isTypeOnly))) continue;
    paths.push(normalize(join(dirname(file), spec.text)));
  }
  return paths;
}

it("исполняемые модули ядра не имеют циклических импортов", () => {
  const files = new Set(readdirSync(root, { recursive: true, encoding: "utf8" }).filter(file =>
    file.endsWith(".ts") && !/\.(test|d)\.ts$/.test(file) && !file.startsWith("testing/")));
  const visited = new Set<string>();
  const stack: string[] = [];
  function visit(file: string) {
    if (!files.has(file) || visited.has(file)) return;
    const start = stack.indexOf(file);
    if (start !== -1) throw new Error([...stack.slice(start), file].join(" → "));
    stack.push(file);
    for (const dependency of runtimeImports(file)) visit(dependency);
    stack.pop();
    visited.add(file);
  }
  for (const file of files) visit(file);
  expect(visited.size).toBeGreaterThan(0);
});
