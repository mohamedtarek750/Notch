import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AR, translate } from "@/features/admin/i18n";

const dir = join(process.cwd(), "features", "admin");
const sources = readdirSync(dir).filter(name => /\.tsx?$/.test(name) && name !== "i18n.ts")
  .map(name => ({ name, text: readFileSync(join(dir, name), "utf8") }));

/** Every English string the Admin Portal passes to t(), plus label tables and navigation labels. */
function adminStrings() {
  const found = new Map<string, string>();
  const add = (key: string, file: string) => { if (!found.has(key)) found.set(key, file); };
  for (const { name, text } of sources) {
    for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)+)"/g)) add(m[1], name);
    // Conditional keys such as t(cond ? "A" : "B").
    for (const m of text.matchAll(/\bt\([^()"]*\?\s*"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)+)"/g)) { add(m[1], name); add(m[2], name); }
    // Label tables passed to t() by key: const X_LABEL = { a: "Text" } and FIELD_MESSAGES.
    for (const table of text.matchAll(/const [A-Z_]*(?:LABEL|MESSAGES|BACK)[A-Z_]*\b[^=]*=\s*\{([^}]*)\}/g)) {
      for (const m of table[1].matchAll(/:\s*"((?:[^"\\]|\\.)+)"/g)) add(m[1], name);
    }
    if (name === "navigation.tsx") for (const m of text.matchAll(/label:\s*"((?:[^"\\]|\\.)+)"/g)) add(m[1], name);
  }
  return found;
}

test("every Admin Portal string has an Arabic translation", () => {
  const missing = [...adminStrings()].filter(([key]) => !(key in AR)).map(([key, file]) => `${file}: ${key}`);
  assert.deepEqual(missing, []);
});

test("Arabic translations keep every {placeholder} of the English text", () => {
  const broken = Object.entries(AR).filter(([en, ar]) => {
    const want = [...en.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    const have = [...ar.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    return want.join() !== have.join();
  }).map(([en]) => en);
  assert.deepEqual(broken, []);
});

test("translate substitutes variables and falls back to English", () => {
  assert.equal(translate("en", "{n} added.", { n: 3 }), "3 added.");
  assert.equal(translate("ar", "Students"), AR.Students);
  assert.equal(translate("ar", "A string that is not translated"), "A string that is not translated");
});
