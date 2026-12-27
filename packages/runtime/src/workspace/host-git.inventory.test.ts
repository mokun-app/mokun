/**
 * One owner for host-side git: a module that starts `git` itself imports
 * `workspace/host-git.ts`, so a repository config written by the sandboxed shell
 * (`core.fsmonitor`, `core.hooksPath`, a diff driver) cannot run on the host.
 * Matched on the TypeScript AST: any call whose first argument is the string
 * "git" counts, whatever the callee is named.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";

const RUNTIME_SRC_MARKER = "packages/runtime/src/";

/** Starts git on something other than the user's workspace, with its own contract. */
const OTHER_CONTRACT: Record<string, string> = {
  "workspace/host-git.ts": "the owner",
  "checkpoints/shell-ghost-git.ts": "private git dir in the project state folder",
  "skills/registry/github-repo-fetch.ts": "shallow fetch of a remote into a scratch directory",
  "design/design-sources.ts": "clone of a remote design source into a scratch directory"
};

/** `execFile`, `spawnSync`, `child_process.spawn`, a local `execFileAsync` wrapper … */
function calleeStartsProcess(callee: ts.Expression): boolean {
  const name = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : "";
  return /exec|spawn/i.test(name);
}

function startsGit(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !calleeStartsProcess(node.expression)) return false;
  const first = node.arguments[0];
  return first !== undefined && ts.isStringLiteralLike(first) && first.text === "git";
}

function importsHostGit(source: ts.SourceFile): boolean {
  return source.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      /(^|\/)host-git\.js$/.test(statement.moduleSpecifier.text)
  );
}

function filesStartingGit(): { rel: string; viaHostGit: boolean }[] {
  const found: { rel: string; viaHostGit: boolean }[] = [];
  for (const abs of listProductTsFiles()) {
    const normalized = abs.split(path.sep).join("/");
    if (!normalized.includes(RUNTIME_SRC_MARKER)) continue;
    const text = readFileSync(abs, "utf8");
    if (!text.includes('"git"')) continue;
    const source = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true);
    let starts = false;
    const visit = (node: ts.Node): void => {
      if (startsGit(node)) starts = true;
      else ts.forEachChild(node, visit);
    };
    visit(source);
    if (starts) {
      const rel = normalized.slice(
        normalized.indexOf(RUNTIME_SRC_MARKER) + RUNTIME_SRC_MARKER.length
      );
      found.push({ rel, viaHostGit: importsHostGit(source) });
    }
  }
  return found;
}

describe("host-side git spawns", () => {
  const starters = filesStartingGit();

  it("find the git spawns this ratchet is about", () => {
    expect(starters.length).toBeGreaterThan(4);
    expect(starters.map((entry) => entry.rel)).toContain("workspace/host-git.ts");
  });

  it("go through workspace/host-git.ts", () => {
    const strays = starters
      .filter((entry) => !entry.viaHostGit)
      .map((entry) => entry.rel)
      .filter((rel) => !(rel in OTHER_CONTRACT));
    expect(strays).toEqual([]);
  });

  it("keep the allowlist honest", () => {
    const spawning = new Set(starters.map((entry) => entry.rel));
    for (const rel of Object.keys(OTHER_CONTRACT)) expect(spawning.has(rel)).toBe(true);
  });
});

/** Reads of work tree or history content: they go through `gitRead` or `hostGit*`, which harden them. */
const CONTENT_READS = new Set(["diff", "log", "ls-files", "show", "status"]);

/**
 * A call that starts a read around the hardening: the contained exec outside its
 * one caller, or a content read handed to `git` / `runHostProgram` directly.
 */
export function unhardenedReads(rel: string, text: string): string[] {
  const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (name === "runContainedExecFile" && rel !== "tools/git/git-read.ts") found.push(name);
      const [program, argv] = node.arguments;
      const direct = name === "runHostProgram" || /^(exec|spawn)/.test(name);
      if (direct && program && ts.isStringLiteralLike(program) && program.text === "git") {
        const verb = argv && ts.isArrayLiteralExpression(argv) ? argv.elements[0] : undefined;
        if (verb && ts.isStringLiteralLike(verb) && CONTENT_READS.has(verb.text)) {
          found.push(`${name} git ${verb.text}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("read-only git calls", () => {
  it("run on the hardened helpers", () => {
    const strays: string[] = [];
    for (const abs of listProductTsFiles()) {
      const normalized = abs.split(path.sep).join("/");
      if (!normalized.includes(RUNTIME_SRC_MARKER)) continue;
      const rel = normalized.slice(
        normalized.indexOf(RUNTIME_SRC_MARKER) + RUNTIME_SRC_MARKER.length
      );
      if (rel in OTHER_CONTRACT) continue;
      strays.push(...unhardenedReads(rel, readFileSync(abs, "utf8")).map((s) => `${rel}: ${s}`));
    }
    expect(strays).toEqual([]);
  });

  it("flags a read that goes around them", () => {
    expect(unhardenedReads("tools/x.ts", `runContainedExecFile("git", args, o);`)).toEqual([
      "runContainedExecFile"
    ]);
    expect(unhardenedReads("tools/x.ts", `runHostProgram("git", ["diff", "-U3"], o);`)).toEqual([
      "runHostProgram git diff"
    ]);
    expect(unhardenedReads("tools/x.ts", `execFileSync("git", ["log"]);`)).toEqual([
      "execFileSync git log"
    ]);
    expect(unhardenedReads("tools/x.ts", `runHostProgram("git", ["add", "."], o);`)).toEqual([]);
    expect(unhardenedReads("tools/x.ts", `gitRead(["diff"], o);`)).toEqual([]);
  });
});

describe("the git tool and the git control tripwire", () => {
  const handlerRel = "tools/definitions/handlers/git-tool-handlers.ts";
  const toolsModule = /(^|\/)git-tools\.js$/;

  function importersOfToolsModule(): string[] {
    const found: string[] = [];
    for (const abs of listProductTsFiles()) {
      const normalized = abs.split(path.sep).join("/");
      if (!normalized.includes(RUNTIME_SRC_MARKER)) continue;
      const source = ts.createSourceFile(
        abs,
        readFileSync(abs, "utf8"),
        ts.ScriptTarget.Latest,
        true
      );
      const imports = source.statements.some(
        (statement) =>
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          toolsModule.test(statement.moduleSpecifier.text)
      );
      if (imports)
        found.push(
          normalized.slice(normalized.indexOf(RUNTIME_SRC_MARKER) + RUNTIME_SRC_MARKER.length)
        );
    }
    return found;
  }

  it("reaches the git tool functions only through the handler dispatch", () => {
    expect(importersOfToolsModule()).toEqual([handlerRel]);
  });

  it("runs every git tool function inside runBehindGitControl", () => {
    const abs = listProductTsFiles().find((file) =>
      file.split(path.sep).join("/").endsWith(handlerRel)
    );
    const source = ts.createSourceFile(
      abs!,
      readFileSync(abs!, "utf8"),
      ts.ScriptTarget.Latest,
      true
    );
    const handler = source.statements.find(
      (statement): statement is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(statement) && statement.name?.text === "handleGitTool"
    );
    let gate: ts.CallExpression | undefined;
    const toolCalls: ts.CallExpression[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        if (name === "runBehindGitControl") gate = node;
        else if (/^git[A-Z]/.test(name)) toolCalls.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(handler!);
    expect(gate).toBeDefined();
    expect(toolCalls.length).toBeGreaterThan(5);
    for (const call of toolCalls) {
      expect(call.getStart(), call.getText()).toBeGreaterThan(gate!.getStart());
      expect(call.getEnd(), call.getText()).toBeLessThan(gate!.getEnd());
    }
  });
});
