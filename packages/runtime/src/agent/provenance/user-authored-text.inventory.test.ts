/**
 * Ratchet: no module decides which user rows are the user's own by reading
 * `fromSession` itself. A negation of it or a row filter over it is a second
 * predicate that forgets the outside parts of an agent run or a command
 * expansion; `userAuthoredText` (and `isSessionSourced` beneath it) is the owner.
 * The converse holds for system-priority artifacts: a module that reads user-row
 * text into a bridge imports the predicate.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI_SRC = path.resolve(RUNTIME_SRC, "../../host/src");
const OWNERS = new Set([
  "runtime/agent/session/session-message-reports.ts",
  "runtime/agent/provenance/user-authored-text.ts"
]);
const ROW_SELECTORS = new Set(["filter", "find", "findLast", "some", "every", "flatMap"]);

function* typeScriptFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory)) {
    const fullPath = path.join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      if (entry !== "node_modules" && entry !== "dist") yield* typeScriptFiles(fullPath);
    } else if (fullPath.endsWith(".ts") && !fullPath.endsWith(".test.ts")) yield fullPath;
  }
}

function isFromSessionAccess(node: ts.Node): boolean {
  return ts.isPropertyAccessExpression(node) && node.name.text === "fromSession";
}

function containsFromSessionAccess(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (isFromSessionAccess(child)) found = true;
    else ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** Lines where `source` negates `.fromSession` or selects rows by it. */
export function rowFilterSites(source: string): number[] {
  const tree = ts.createSourceFile("probe.ts", source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    const negated =
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.ExclamationToken &&
      isFromSessionAccess(node.operand);
    const selects =
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ROW_SELECTORS.has(node.expression.name.text) &&
      node.arguments.some(
        (argument) =>
          (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) &&
          containsFromSessionAccess(argument.body)
      );
    if (negated || selects) {
      lines.push(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return lines;
}

describe("user-authored text has one owner", () => {
  it("recognizes a negation and a selecting callback", () => {
    expect(rowFilterSites("rows.filter((m) => m.role === 'user' && !m.fromSession);")).toHaveLength(
      2
    );
    expect(rowFilterSites("const x = rows.map((m) => (m.fromSession ? 1 : 0));")).toEqual([]);
  });

  it("no module outside the owner filters user rows by fromSession", () => {
    const offenders: string[] = [];
    for (const [label, root] of [
      ["runtime", RUNTIME_SRC],
      ["host", CLI_SRC]
    ] as const) {
      for (const file of typeScriptFiles(root)) {
        const rel = `${label}/${path.relative(root, file).split(path.sep).join("/")}`;
        if (OWNERS.has(rel)) continue;
        for (const line of rowFilterSites(readFileSync(file, "utf8"))) {
          offenders.push(`${rel}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** Modules that quote user-row text into a system-role artifact (bridge). */
const SYSTEM_ARTIFACT_BUILDERS: Record<string, "predicate" | "bridge-source"> = {
  "agent/orchestrator/context-bridge-source.ts": "predicate",
  "agent/orchestrator/context-bridge-goals.ts": "bridge-source",
  "agent/orchestrator/context-bridge-scan.ts": "bridge-source",
  "agent/orchestrator/context-bridge.ts": "bridge-source"
};

/** Compaction-adjacent modules that name the user role only to count or order messages. */
const ROLE_COUNTING_ONLY = new Set([
  "agent/orchestrator/history/history-compaction.ts",
  "agent/turn/history/prompt-compaction-policy.ts",
  "sessions/compaction-checkpoint.ts"
]);

function importedNames(source: string, specifierEnd: string): Set<string> {
  const tree = ts.createSourceFile("probe.ts", source, ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    if (!statement.moduleSpecifier.text.endsWith(specifierEnd)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add(element.name.text);
    }
  }
  return names;
}

function mentionsUserRole(source: string): boolean {
  return /role\s*[!=]==\s*"user"/.test(source);
}

describe("system-priority artifacts read user rows through the predicate", () => {
  it("each bridge builder imports the predicate or its bridge wrapper", () => {
    const offenders: string[] = [];
    for (const [rel, via] of Object.entries(SYSTEM_ARTIFACT_BUILDERS)) {
      const source = readFileSync(path.join(RUNTIME_SRC, rel), "utf8");
      const ok =
        via === "predicate"
          ? importedNames(source, "user-authored-text.js").has("userAuthoredText")
          : importedNames(source, "context-bridge-source.js").has("bridgeMessageText");
      if (!ok) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("no other bridge or compaction module reads user-row text unlisted", () => {
    const offenders: string[] = [];
    const roots = ["agent/orchestrator", "agent"].map((dir) => path.join(RUNTIME_SRC, dir));
    const seen = new Set<string>();
    for (const root of roots) {
      for (const entry of readdirSync(root)) {
        const full = path.join(root, entry);
        if (!full.endsWith(".ts") || full.endsWith(".test.ts") || seen.has(full)) continue;
        seen.add(full);
        if (!/context-bridge|compaction|checkpoint/.test(entry)) continue;
        const rel = `agent/${path.relative(path.join(RUNTIME_SRC, "agent"), full).split(path.sep).join("/")}`;
        if (rel in SYSTEM_ARTIFACT_BUILDERS || ROLE_COUNTING_ONLY.has(rel)) continue;
        if (mentionsUserRole(readFileSync(full, "utf8"))) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
