/**
 * Every host-side `git` the runtime or CLI starts carries host-git's `-c`
 * overrides (fsmonitor off, hooks off for inspect, no local-file protocol for a
 * fetch): the sandboxed shell can write the repository config the next host
 * call would otherwise obey. A file that starts `git` imports them from
 * `workspace/host-git.ts`, or is a reviewed exception with its reason.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const SPAWNERS = new Set([
  "execFile",
  "execFileSync",
  "execFileAsync",
  "execFileLearned",
  "runContainedExecFile",
  "spawn",
  "spawnSync"
]);

/** Reviewed files that start git without the overrides, file -> why. */
const UNOVERRIDDEN_ALLOW: Record<string, string> = {};

export function startsGitWithoutOverrides(source: string): boolean {
  const tree = ts.createSourceFile("f.ts", source, ts.ScriptTarget.Latest, true);
  let startsGit = false;
  let importsOverrides = false;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression)
        ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : "";
      const first = node.arguments[0];
      if (SPAWNERS.has(callee) && first && ts.isStringLiteralLike(first) && first.text === "git") {
        startsGit = true;
      }
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      /(^|\/)host-git\.js$/.test(node.moduleSpecifier.text)
    ) {
      importsOverrides = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return startsGit && !importsOverrides;
}

describe("host git overrides", () => {
  it("every file that starts git imports host-git or is a reviewed exception", async () => {
    const hits: string[] = [];
    for (const pkg of ["runtime", "host"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, "packages", pkg, "src"),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (/\.test\.ts$|\.d\.ts$/.test(relative)) continue;
        const file = path.posix.join("packages", pkg, "src", relative);
        if (file === "packages/runtime/src/workspace/host-git.ts" || file in UNOVERRIDDEN_ALLOW) {
          continue;
        }
        if (startsGitWithoutOverrides(readFileSync(path.join(ROOT, file), "utf8"))) hits.push(file);
      }
    }
    expect(hits).toEqual([]);
  });

  it("flags a bare git start and accepts one that imports host-git", () => {
    expect(startsGitWithoutOverrides(`execFile("git", ["status"]);`)).toBe(true);
    expect(
      startsGitWithoutOverrides(
        `import { hostGitFetchArgs } from "../workspace/host-git.js"; execFile("git", hostGitFetchArgs(a));`
      )
    ).toBe(false);
    expect(startsGitWithoutOverrides(`execFile("node", ["-v"]);`)).toBe(false);
  });
});
