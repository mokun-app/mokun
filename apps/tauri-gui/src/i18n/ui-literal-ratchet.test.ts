/**
 * Ratchet: chrome text goes through the catalog (`uiText`), never inline.
 * Counts the hard-coded UI words per component file — JSX text and string
 * literals in user-facing props — and fails when any file has more than its
 * baseline, or a new file has any. When a file gets fewer, lower its row
 * (`UPDATE_UI_LITERAL_BASELINE=1` rewrites the table). A language ships only
 * once this table is empty (`SHIPPED_UI_LOCALES`).
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { BASE_UI_LOCALE, SHIPPED_UI_LOCALES } from "./ui-locales.js";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const BASELINE = fileURLToPath(new URL("./ui-literal-baseline.json", import.meta.url));

/** Props whose value a user reads or hears. */
const TEXT_PROPS = new Set([
  "title",
  "label",
  "placeholder",
  "aria-label",
  "aria-description",
  "alt",
  "description",
  "tooltip",
  "hint",
  "emptyTitle",
  "emptyMessage",
  "confirmLabel",
  "cancelLabel"
]);

const HAS_LETTER = /\p{L}/u;

/**
 * Language-free tokens a catalog must not carry (AGENTS.md: paths, URLs,
 * identifiers, units stay literal): product names, units, key names and
 * algorithm ids that read the same in every UI language.
 */
const VERBATIM_TOKENS = new Set(["Mokun", "px", "esc", "A", "sha256"]);

/** True when the literal is a URL, JSON/code sample, file name or verbatim token — not prose. */
function isLanguageFree(text: string): boolean {
  const value = text.trim();
  return (
    VERBATIM_TOKENS.has(value) ||
    value.includes("://") ||
    /^[[{]/.test(value) ||
    /^[\w.-]+\.[A-Za-z0-9]+$/.test(value)
  );
}

function isChromeText(text: string): boolean {
  return HAS_LETTER.test(text) && !isLanguageFree(text);
}

function componentFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== "test") out.push(...componentFiles(full));
    } else if (entry.endsWith(".tsx") && !entry.endsWith(".test.tsx")) {
      out.push(full);
    }
  }
  return out;
}

function literalCount(file: string): number {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && isChromeText(node.text)) count += 1;
    if (ts.isJsxAttribute(node) && TEXT_PROPS.has(node.name.getText(source))) {
      const init = node.initializer;
      const literal = init && ts.isJsxExpression(init) && init.expression ? init.expression : init;
      if (
        literal &&
        (ts.isStringLiteral(literal) || ts.isNoSubstitutionTemplateLiteral(literal)) &&
        isChromeText(literal.text)
      ) {
        count += 1;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

function measure(): Record<string, number> {
  const rows: Record<string, number> = {};
  for (const file of componentFiles(SRC).sort()) {
    const count = literalCount(file);
    if (count > 0) rows[path.relative(SRC, file).split(path.sep).join("/")] = count;
  }
  return rows;
}

describe("UI literal ratchet", () => {
  it("adds no hard-coded chrome text outside the catalog", () => {
    const measured = measure();
    if (process.env.UPDATE_UI_LITERAL_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify(measured, null, 2)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
    const grown = Object.entries(measured)
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} > ${baseline[file] ?? 0}`);
    expect(grown, "move new UI text into src/i18n/catalogs (uiText)").toEqual([]);
  });

  it("ships no language besides the base while chrome text is still inline", () => {
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
    if (Object.keys(baseline).length > 0) {
      expect(SHIPPED_UI_LOCALES, "a half-translated UI must not ship").toEqual([BASE_UI_LOCALE]);
    }
  });

  it("keeps the baseline tight", () => {
    const measured = measure();
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
    const stale = Object.entries(baseline)
      .filter(([file, count]) => (measured[file] ?? 0) < count)
      .map(([file, count]) => `${file}: ${measured[file] ?? 0} < ${count}`);
    expect(stale, "lower the baseline (UPDATE_UI_LITERAL_BASELINE=1)").toEqual([]);
  });
});
