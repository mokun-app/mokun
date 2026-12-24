import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";

/**
 * Contrastive match is the multilingual user-intent owner. New cosine/margin
 * helpers or per-language regex owners for act-class are a regression. Chat
 * tool groups have no intent owner at all — the chat surface is fixed.
 */
const RUNTIME_SRC_MARKER = "packages/runtime/src/";

const SOURCES = listProductTsFiles()
  .map((abs) => abs.split(path.sep).join("/"))
  .filter((abs) => abs.includes(RUNTIME_SRC_MARKER))
  .map((abs) => ({
    rel: abs.slice(abs.indexOf(RUNTIME_SRC_MARKER) + RUNTIME_SRC_MARKER.length),
    text: readFileSync(abs, "utf8")
  }));

function parse(rel: string, text: string): ts.SourceFile {
  return ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** True when the source names `matchContrastiveIntent` / `matchContrastiveIntents`. */
function usesContrastiveMatch(rel: string, text: string): boolean {
  if (!text.includes("matchContrastiveIntent")) return false;
  let uses = false;
  walk(parse(rel, text), (node) => {
    if (
      ts.isIdentifier(node) &&
      (node.text === "matchContrastiveIntent" || node.text === "matchContrastiveIntents")
    ) {
      uses = true;
    }
  });
  return uses;
}

/** Value imports from the contrastive-match module (a type-only import passes the embedder through). */
function valueImportsOfContrastiveMatch(rel: string, text: string): string[] {
  if (!text.includes("contrastive-match")) return [];
  const hits: string[] = [];
  for (const statement of parse(rel, text).statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    if (!/contrastive-match(?:\.js)?$/.test(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const bindings = clause.namedBindings;
    const onlyTypeNames =
      !clause.name &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      bindings.elements.every((element) => element.isTypeOnly);
    if (!onlyTypeNames) hits.push(statement.moduleSpecifier.text);
  }
  return hits;
}

function declaresFunctionNamed(rel: string, text: string, pattern: RegExp): boolean {
  let declared = false;
  walk(parse(rel, text), (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && pattern.test(node.name.text)) {
      declared = true;
    }
  });
  return declared;
}

/**
 * Structural owners (pasted output, occupancy, file names, addresses) — no
 * embeddings and no word tables.
 */
const LEXICAL_FAST_PATHS = [
  "agent/task-harness/task-harness-act-class.ts",
  "agent/greenfield-task-detection.ts",
  "agent/orchestrator/run-goal-policy.ts",
  "agent/file-acquisition-playbook.ts",
  "agent/code-localization.ts"
] as const;

/** Modules that may name `matchContrastiveIntent(s)`: the matcher itself and the named overlays. */
const CONTRASTIVE_CALLERS = new Set([
  "embeddings/contrastive-match.ts",
  "embeddings/index.ts",
  "embeddings/calibrate-contrastive-intent.ts",
  "embeddings/calibration/run-threshold-calibration.ts",
  "agent/task-harness/task-harness-semantic.ts",
  // Submit view: the spec-driven artifact family of a chat request (routing hint).
  "agent/task-harness/task-harness-deliverable-view.ts"
]);

describe("contrastive intent inventory", () => {
  it("calls matchContrastiveIntent(s) only from the named overlays", () => {
    const callers = SOURCES.filter(({ rel, text }) => usesContrastiveMatch(rel, text)).map(
      ({ rel }) => rel
    );
    expect(callers.filter((rel) => !CONTRASTIVE_CALLERS.has(rel))).toEqual([]);
    // The act-class overlay is a real caller, not a lookalike.
    expect(callers).toContain("agent/task-harness/task-harness-semantic.ts");
  });

  it("keeps cosine math out of the act-class overlay", () => {
    const semantic = SOURCES.find(
      ({ rel }) => rel === "agent/task-harness/task-harness-semantic.ts"
    )!;
    expect(declaresFunctionNamed(semantic.rel, semantic.text, /^cosine/)).toBe(false);
  });

  it("keeps lexical fast paths lexical — the overlay owns embeddings", () => {
    for (const rel of LEXICAL_FAST_PATHS) {
      const source = SOURCES.find((candidate) => candidate.rel === rel);
      expect(source, `${rel} exists`).toBeDefined();
      expect(valueImportsOfContrastiveMatch(rel, source!.text), rel).toEqual([]);
    }
  });

  it("recognizes the import and call shapes", () => {
    const text = [
      'import type { ContrastiveEmbedFn } from "../embeddings/contrastive-match.js";',
      'import { type ContrastiveEmbedFn as E } from "../embeddings/contrastive-match.js";',
      'import { cosineSimilarity } from "../embeddings/contrastive-match.js";'
    ].join("\n");
    expect(valueImportsOfContrastiveMatch("a.ts", text)).toEqual([
      "../embeddings/contrastive-match.js"
    ]);
    expect(usesContrastiveMatch("a.ts", "const r = match.matchContrastiveIntents(q);")).toBe(true);
    expect(usesContrastiveMatch("a.ts", "// matchContrastiveIntent is not called")).toBe(false);
  });

  it("never copies an act-class prototype into its anti set", async () => {
    const { ACT_CLASS_ANTI, ACT_CLASS_EXAMPLES } =
      await import("../agent/task-harness/task-harness-semantic.js");
    const labeled = new Set(ACT_CLASS_EXAMPLES.map((example) => example.text.trim().toLowerCase()));
    expect(ACT_CLASS_ANTI.filter((anti) => labeled.has(anti.trim().toLowerCase()))).toEqual([]);
  });
});
