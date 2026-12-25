/**
 * RecoveryModeKind / RecoveryNextAction have a living
 * mint site. Dead union members crowd the tail and contradict L4 (every
 * recoverable control must be achievable). Pattern: guard-registry.test.ts.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  allNodes,
  lineOf,
  parseSource,
  propertyAssignments,
  stringUnionMembers
} from "../../../../../../scripts/release/source-ast.mjs";
import { NEXT_ACTION_IMPERATIVES } from "./recovery-mode.js";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(THIS_DIR, "../../..");
const RECOVERY_MODE_SRC = path.join(THIS_DIR, "recovery-mode.ts");

/**
 * Kinds that legitimately have no production `kind: "…"` mint. Empty today.
 */
const KIND_UNUSED_BY_DESIGN: Record<string, string> = {};

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      collectSourceFiles(full, out);
      continue;
    }
    if (!entry.endsWith(".ts")) continue;
    if (entry.endsWith(".test.ts")) continue;
    out.push(full);
  }
  return out;
}

/** Every `kind: "<id>"` assignment in the code, keyed by id with the files that mint it. */
function collectKindMints(excludeFiles: Set<string>): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const file of collectSourceFiles(SRC_ROOT)) {
    if (excludeFiles.has(file)) continue;
    const sf = parseSource(readFileSync(file, "utf8"), file);
    for (const { value } of propertyAssignments(sf, "kind")) {
      if (!ts.isStringLiteralLike(value) || !/^[a-z_]+$/.test(value.text)) continue;
      const where = used.get(value.text) ?? [];
      where.push(path.relative(SRC_ROOT, file));
      used.set(value.text, where);
    }
  }
  return used;
}

/**
 * String literals anywhere in the value given to `requiredNextAction` — a plain
 * literal or a (multi-line) ternary like `whole ? "rewrite_existing_file" : "use_symbol_edit"`.
 */
function collectRequiredNextActionIds(excludeFiles: Set<string>): Map<string, string[]> {
  const used = new Map<string, string[]>();
  const record = (id: string, rel: string): void => {
    const where = used.get(id) ?? [];
    where.push(rel);
    used.set(id, where);
  };
  const literalsIn = (node: ts.Node, rel: string): void => {
    if (ts.isStringLiteral(node) && /^[a-z_]+$/.test(node.text)) record(node.text, rel);
    ts.forEachChild(node, (child) => literalsIn(child, rel));
  };
  for (const file of collectSourceFiles(SRC_ROOT)) {
    if (excludeFiles.has(file)) continue;
    const source = readFileSync(file, "utf8");
    if (!source.includes("requiredNextAction")) continue;
    const rel = path.relative(SRC_ROOT, file);
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAssignment(node) && node.name.getText(tree) === "requiredNextAction") {
        literalsIn(node.initializer, rel);
      } else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === "requiredNextAction"
      ) {
        literalsIn(node.right, rel);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return used;
}

/** Lines assigning `activeRecoveryMode` (not the private backing field). */
function directActiveModeAssignments(sf: ts.SourceFile): number[] {
  return allNodes(sf)
    .filter((node): node is ts.BinaryExpression => {
      if (!ts.isBinaryExpression(node)) return false;
      if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
      const target = node.left;
      const name = ts.isIdentifier(target)
        ? target.text
        : ts.isPropertyAccessExpression(target)
          ? target.name.text
          : "";
      if (name !== "activeRecoveryMode") return false;
      return true;
    })
    .map((node) => lineOf(sf, node));
}

describe("RecoveryModeKind / RecoveryNextAction have living mint sites", () => {
  const modeSource = parseSource(readFileSync(RECOVERY_MODE_SRC, "utf8"), RECOVERY_MODE_SRC);
  const kinds = stringUnionMembers(modeSource, "RecoveryModeKind");
  const nextActions = stringUnionMembers(modeSource, "RecoveryNextAction");
  const exclude = new Set([RECOVERY_MODE_SRC]);
  const kindMints = collectKindMints(exclude);
  const nextMints = collectRequiredNextActionIds(exclude);

  it("parses the unions (the scan itself must not silently break)", () => {
    expect(kinds.length).toBeGreaterThan(15);
    expect(nextActions.length).toBeGreaterThan(15);
  });

  it("every RecoveryModeKind is minted in non-test code (or named unused)", () => {
    const orphans = kinds.filter((id) => !kindMints.has(id) && !KIND_UNUSED_BY_DESIGN[id]);
    expect(orphans, 'kind in the union but no production kind: "…" mint').toEqual([]);
  });

  it("the unused-kind list has no stale entries", () => {
    const stale = Object.keys(KIND_UNUSED_BY_DESIGN).filter(
      (id) => !kinds.includes(id) || kindMints.has(id)
    );
    expect(stale, "documented unused but now minted, or gone from the union").toEqual([]);
  });

  it("every RecoveryNextAction is assigned in non-test code", () => {
    const orphans = nextActions.filter((id) => !nextMints.has(id));
    expect(orphans, 'next action in the union but no requiredNextAction: "…" mint').toEqual([]);
  });

  it("NEXT_ACTION_IMPERATIVES keys match the RecoveryNextAction union 1:1", () => {
    expect(Object.keys(NEXT_ACTION_IMPERATIVES).sort()).toEqual([...nextActions].sort());
  });

  it("production code does not assign activeRecoveryMode directly", () => {
    const hits: string[] = [];
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const sf = parseSource(readFileSync(file, "utf8"), file);
      for (const line of directActiveModeAssignments(sf)) {
        hits.push(`${path.relative(SRC_ROOT, file)}:${line}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("spots a direct assignment but not the backing field or a comment", () => {
    const parse = (text: string): ts.SourceFile => parseSource(text, "probe.ts");
    expect(directActiveModeAssignments(parse("ctx.activeRecoveryMode = mode;"))).toEqual([1]);
    expect(directActiveModeAssignments(parse("activeRecoveryMode = null;"))).toEqual([1]);
    expect(directActiveModeAssignments(parse("this._activeRecoveryMode = mode;"))).toEqual([]);
    expect(directActiveModeAssignments(parse("// ctx.activeRecoveryMode = mode;"))).toEqual([]);
  });
});
