/**
 * A spawn plan can be a passthrough (no usable OS sandbox). Every consumer of
 * `resolveShellSpawnPlan` or its wrapper `resolveShellPlan` either reads `plan.sandboxed` / `plan.containment` and declines or falls
 * back deliberately, or is a reviewed spawn that the user initiated and that an
 * ask policy or an in-process allowlist already covers.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./tools/workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/** Reviewed consumers that do not branch on `plan.sandboxed`, file -> why. */
const UNCHECKED_PLAN_ALLOW: Record<string, string> = {
  "packages/runtime/src/tools/definitions/handlers/shell/shell-spawn.ts":
    "shell_exec / terminal: the user-visible ask policy decides on passthrough before the spawn",
  "packages/runtime/src/hooks/skill-hook-spawn.ts":
    "skill hooks: the approval card states the containment (resolveSkillHookContainment) before the first run",
  "packages/runtime/src/agent/agent-runs/script-run.ts":
    "script agent: the command is the user's own agent definition, not model text; in prefer mode a missing OS sandbox is the defined passthrough, as for the shell tool"
};

const DEFINITION_AND_REEXPORT = new Set([
  "packages/runtime/src/tools/shell-sandbox/resolve-shell-spawn-plan.ts",
  "packages/runtime/src/tools/shell-sandbox/index.ts"
]);

/** The plan owner and its wrapper `resolveShellPlan`, whose result carries `containment` instead of `sandboxed`. */
const PLAN_RESOLVERS = new Set(["resolveShellSpawnPlan", "resolveShellPlan"]);
const PLAN_VERDICTS = new Set(["sandboxed", "containment"]);

export function callsPlanWithoutCheck(source: string): boolean {
  const tree = ts.createSourceFile("f.ts", source, ts.ScriptTarget.Latest, true);
  let calls = false;
  let checksSandboxed = false;
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      PLAN_RESOLVERS.has(node.expression.text)
    ) {
      calls = true;
    }
    if (ts.isPropertyAccessExpression(node) && PLAN_VERDICTS.has(node.name.text)) {
      checksSandboxed = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return calls && !checksSandboxed;
}

describe("spawn plan consumers", () => {
  it("every consumer checks plan.sandboxed or is on the reviewed list", async () => {
    const hits: string[] = [];
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(ROOT, "packages/runtime/src"),
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.ts$/
    });
    for (const relative of files) {
      if (/\.test\.ts$|\.d\.ts$/.test(relative)) continue;
      const file = path.posix.join("packages/runtime/src", relative);
      if (DEFINITION_AND_REEXPORT.has(file) || file in UNCHECKED_PLAN_ALLOW) continue;
      if (callsPlanWithoutCheck(readFileSync(path.join(ROOT, file), "utf8"))) hits.push(file);
    }
    expect(hits).toEqual([]);
  });

  it("flags a consumer that never reads plan.sandboxed", () => {
    expect(callsPlanWithoutCheck(`const p = resolveShellSpawnPlan(x); spawn(p.argv[0]);`)).toBe(
      true
    );
    expect(
      callsPlanWithoutCheck(`const p = resolveShellSpawnPlan(x); if (!p.sandboxed) return;`)
    ).toBe(false);
  });

  it("follows the resolveShellPlan wrapper and accepts its containment verdict", () => {
    expect(callsPlanWithoutCheck(`const p = resolveShellPlan(x); spawn(p.binary, p.args);`)).toBe(
      true
    );
    expect(
      callsPlanWithoutCheck(
        `const p = resolveShellPlan(x); const c = p.containment; spawn(p.binary);`
      )
    ).toBe(false);
  });
});
