/**
 * A child process never inherits the raw host environment. `spawn` / `execFile` /
 * `exec` / `fork` with an `env` option take `buildUserToolEnv` (strips the host's
 * IPC token, host secret and `*_API_KEY` material); `process.env` itself, or an
 * object spreading it, is reserved for the reviewed sites below.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./tools/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SPAWNERS = new Set([
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "exec",
  "execSync",
  "fork",
  "execFileAsync",
  "execFileLearned",
  "runHostProgram"
]);

/** Reviewed full-environment spawns, file -> why the child legitimately needs it. */
const FULL_ENV_ALLOW: Record<string, string> = {
  "packages/runtime/src/scip/scip-indexer.ts":
    "bundled SCIP indexer reads the workspace's sources and tsconfig and runs none of them (toolExecEnv only adds the bundled PATH)",
  "packages/runtime/src/tools/workspace-document-search.ts":
    "bundled ripgrep file listing; toolExecEnv only adds the bundled PATH"
};

/**
 * Spawns that pass no `env` and so inherit the whole host environment, as a
 * per-file ceiling. Reviewed: each starts a fixed-purpose OS or bundled binary
 * (git, ps, lsof, tar, hdiutil, unzip, osascript, a Mokun-owned script) whose
 * argv holds no workspace-controlled command. A file that is new or grows past
 * its count fails: give the new spawn `buildUserToolEnv` or an explicit env.
 */
const ENV_OMITTED_CEILING: Record<string, number> = {
  "packages/runtime/src/backup/backup-test-fixtures.ts": 1,
  "packages/runtime/src/diagnostics/post-edit-diagnostics.ts": 1,
  "packages/runtime/src/mcp/oauth-provider.ts": 1,
  "packages/runtime/src/platform/login-shell-env.ts": 1,
  "packages/runtime/src/platform/process-group.ts": 1,
  "packages/runtime/src/skills/skill-exporter.ts": 1,
  "packages/runtime/src/skills/skill-package-source.ts": 1,
  "packages/runtime/src/tools/host-git.ts": 2,
  "packages/runtime/src/utils/os-secret-core.ts": 1,
  "packages/runtime/src/utils/process-identity.ts": 2,
  "packages/runtime/src/replay/kv-cache-truth.ts": 1,
  "packages/runtime/src/tools/browser-pane/browser-pane-downloads.ts": 1,
  "packages/runtime/src/tools/browser-pane/listening-port-owner.ts": 1,
  "packages/runtime/src/tools/document/office-pack.ts": 6,
  "packages/runtime/src/tools/shell-sandbox/os-sandbox-readiness.ts": 1,
  "packages/runtime/src/tools/shell-sandbox/process-tree-memory.ts": 1,
  "packages/runtime/src/tools/definitions/handlers/web-donsetch-install.ts": 1,
  "packages/runtime/src/tools/document/fixtures/cowork-formats.ts": 3,
  "packages/cli/src/gui/codegraph-launch.ts": 1,
  "packages/cli/src/gui/process-liveness.ts": 1
};

function spreadsProcessEnv(expression: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.expression.getText() === "process" && expression.name.text === "env";
  }
  if (ts.isObjectLiteralExpression(expression)) {
    return expression.properties.some(
      (property) => ts.isSpreadAssignment(property) && spreadsProcessEnv(property.expression)
    );
  }
  return false;
}

/** `env: toolExecEnv()` spreads the whole host env, exactly like `process.env`. */
function inheritsHostEnv(expression: ts.Expression): boolean {
  if (spreadsProcessEnv(expression)) return true;
  if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression)) {
    return expression.expression.text === "toolExecEnv";
  }
  if (ts.isObjectLiteralExpression(expression)) {
    return expression.properties.some(
      (property) => ts.isSpreadAssignment(property) && inheritsHostEnv(property.expression)
    );
  }
  return false;
}

/**
 * Options absent, or an object literal with neither `env` nor a spread: the
 * child inherits `process.env`. Options held in a variable are not judged.
 */
function omitsEnv(callee: string, args: readonly ts.Expression[]): boolean {
  const literal = args.slice(1).find(ts.isObjectLiteralExpression);
  if (literal) {
    return !literal.properties.some(
      (property) =>
        ts.isSpreadAssignment(property) ||
        (property.name !== undefined && property.name.getText() === "env")
    );
  }
  const optionsIndex = callee === "exec" || callee === "execSync" ? 1 : 2;
  const candidate = args[optionsIndex];
  return !candidate || ts.isArrowFunction(candidate) || ts.isFunctionExpression(candidate);
}

/** Local names bound to node's own process starters: imports from child_process and `promisify(execFile)` aliases. */
function nodeSpawnNames(tree: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteralLike(node.moduleSpecifier) &&
      /^(node:)?child_process$/.test(node.moduleSpecifier.text)
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          if ((element.propertyName ?? element.name).text !== "exec") names.add(element.name.text);
        }
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText() === "promisify" &&
      node.initializer.arguments[0]?.getText() === "execFile"
    ) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return names;
}

function rawEnvSpawns(file: string, source: string, mode: "raw" | "omitted" = "raw"): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const nodeNames = nodeSpawnNames(tree);
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : ts.isIdentifier(node.expression)
          ? node.expression.text
          : "";
      if (mode === "omitted") {
        if (ts.isIdentifier(node.expression) && nodeNames.has(callee)) {
          if (omitsEnv(callee, node.arguments)) {
            hits.push(
              `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`
            );
          }
        }
      } else if (SPAWNERS.has(callee)) {
        for (const arg of node.arguments) {
          if (!ts.isObjectLiteralExpression(arg)) continue;
          for (const property of arg.properties) {
            if (
              ts.isPropertyAssignment(property) &&
              property.name.getText() === "env" &&
              inheritsHostEnv(property.initializer)
            ) {
              hits.push(
                `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`
              );
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

describe("child process environment", () => {
  it("no spawn hands a child the raw process.env outside the reviewed list", async () => {
    const hits: string[] = [];
    for (const directory of ["packages/runtime/src", "packages/cli/src"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, directory),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (relative.endsWith(".test.ts") || relative.endsWith(".d.ts")) continue;
        const file = path.posix.join(directory, relative);
        if (file in FULL_ENV_ALLOW) continue;
        hits.push(...rawEnvSpawns(file, readFileSync(path.join(ROOT, file), "utf8")));
      }
    }
    expect(hits).toEqual([]);
  });

  it("no new spawn leaves env unset past the reviewed ceiling", async () => {
    const counts: Record<string, number> = {};
    for (const directory of ["packages/runtime/src", "packages/cli/src"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, directory),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (relative.endsWith(".test.ts") || relative.endsWith(".d.ts")) continue;
        const file = path.posix.join(directory, relative);
        const found = rawEnvSpawns(file, readFileSync(path.join(ROOT, file), "utf8"), "omitted");
        if (found.length > 0) counts[file] = found.length;
      }
    }
    const over = Object.entries(counts).filter(([file, n]) => n > (ENV_OMITTED_CEILING[file] ?? 0));
    expect(over).toEqual([]);
  });

  it("detects toolExecEnv, an absent env and a process.env spread", () => {
    expect(rawEnvSpawns("f.ts", `spawn("x", [], { env: toolExecEnv() });`)).toHaveLength(1);
    expect(
      rawEnvSpawns("f.ts", `execFile("x", [], { env: { ...toolExecEnv(), A: "1" } });`)
    ).toHaveLength(1);
    const imported = `import { spawn, execFile } from "node:child_process";\n`;
    expect(rawEnvSpawns("f.ts", imported + `spawn("x", [], { cwd });`, "omitted")).toHaveLength(1);
    expect(rawEnvSpawns("f.ts", imported + `execFile("x", ["a"]);`, "omitted")).toHaveLength(1);
    expect(rawEnvSpawns("f.ts", imported + `spawn("x", [], { env });`, "omitted")).toEqual([]);
    // A local wrapper named like a spawner is not node's.
    expect(rawEnvSpawns("f.ts", `execFile("x", ["a"], { cwd });`, "omitted")).toEqual([]);
  });

  it("detects a spread of process.env", () => {
    const source = `execFile("x", [], { env: { ...process.env, A: "1" } }); spawn("y", { env: process.env });`;
    expect(rawEnvSpawns("f.ts", source)).toHaveLength(2);
  });
});
