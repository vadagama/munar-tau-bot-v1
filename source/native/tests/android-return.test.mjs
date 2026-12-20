import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../android-return/index.html", import.meta.url), "utf8");
const scripts = new JSDOM(html, { url: "https://return.test/resident" }).window.document.querySelectorAll("script[src]");
assert.equal(scripts.length, 1);
const scriptUrl = new URL(scripts[0].src);
assert.equal(scriptUrl.origin, "https://return.test");
const script = await readFile(new URL("../android-return" + scriptUrl.pathname, import.meta.url), "utf8");
for (const [product, search, result] of [
  ["resident", "?code=fixture_1", "code=fixture_1"],
  ["staff", "?code=fixture-2", "code=fixture-2"],
  ["resident", "?error=access_denied", "error=access_denied"],
  ["staff", "?code=unused&error=access_denied", "error=access_denied"],
  ["unknown", "?code=unused", null],
]) {
  test("возврат из Telegram на Android " + product + search, () => {
    const dom = new JSDOM(html, { url: "https://return.test/" + product + search, runScripts: "outside-only" });
    try {
      dom.window.eval(script);
      const link = dom.window.document.querySelector("a");
      assert.equal(dom.window.location.search, "");
      assert.equal(link.hidden, result === null);
      assert.equal(link.getAttribute("href"), result === null ? null :
        `intent://auth/callback?${result}#Intent;scheme=kz.munartau.${product};package=kz.munartau.${product};end`);
    } finally {
      dom.window.close();
    }
  });
}
