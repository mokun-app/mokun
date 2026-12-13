import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseSource, stringLiterals } from "../../../../scripts/release/source-ast.mjs";

/**
 * Live retrieval must go through the live_memories view. Raw table reads are
 * only allowed inside the memory-store modules (schema, mutations, by-id, FTS
 * join, purge). This lint scans the string literals of packages/ source for SQL
 * that selects/deletes from the base table outside those modules.
 */
const ALLOWED_MEMORY_STORE_PREFIX = "memory-store";
const SQL_FROM_MEMORIES_RE = /\bFROM\s+memories\b/i;

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
}

function shouldSkipDir(name: string): boolean {
  return (
    name === "node_modules" ||
    name === "dist" ||
    name === "runtime-dist" ||
    name === ".git" ||
    name === "DerivedData"
  );
}

function walkFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (shouldSkipDir(entry)) continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
      continue;
    }
    if (/\.(ts|tsx|js|mjs|cjs|sql)$/.test(entry)) out.push(full);
  }
}

/** String literals of a source file; a `.sql` file is one literal. */
function sqlLiterals(file: string): Array<{ text: string; line: number }> {
  const text = readFileSync(file, "utf8");
  return file.endsWith(".sql") ? [{ text, line: 1 }] : stringLiterals(parseSource(text, file));
}

function isAllowedMemoryStore(rel: string): boolean {
  if (!rel.includes("/memory/")) return false;
  const base = path.basename(rel, path.extname(rel));
  // Allow memory-store.ts and extracted siblings (memory-store-db-init.ts, …).
  return base === ALLOWED_MEMORY_STORE_PREFIX || base.startsWith(`${ALLOWED_MEMORY_STORE_PREFIX}-`);
}

describe("live_memories CI lint", () => {
  it("flags SQL in single-line and multi-line literals, not in comments", () => {
    const flagged = (code: string): boolean =>
      stringLiterals(parseSource(code, "probe.ts")).some(({ text }) =>
        SQL_FROM_MEMORIES_RE.test(text)
      );
    expect(flagged('db.prepare("SELECT id FROM memories WHERE id = ?")')).toBe(true);
    expect(flagged("db.prepare(`SELECT id\n   FROM memories\n WHERE id = ?`)")).toBe(true);
    expect(flagged("// SELECT id FROM memories\nconst a = 1;")).toBe(false);
    expect(flagged('db.prepare("SELECT id FROM live_memories")')).toBe(false);
  });

  it("fails when raw memories-table SQL appears outside the memory-store module", () => {
    const root = repoRoot();
    const packagesDir = path.join(root, "packages");
    const files: string[] = [];
    walkFiles(packagesDir, files);
    const selfRel = path
      .relative(root, fileURLToPath(import.meta.url))
      .split(path.sep)
      .join("/");

    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (rel === selfRel) continue;
      if (isAllowedMemoryStore(rel)) continue;
      // Only string literals count — not comments/docs that name the table.
      for (const { text, line } of sqlLiterals(file)) {
        if (SQL_FROM_MEMORIES_RE.test(text)) violations.push(`${rel}:${line}: ${text.trim()}`);
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });
});
