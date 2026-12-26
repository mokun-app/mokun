/**
 * `recordBeforeWrite`, `moveSubject` and `removeSubject` record into the
 * agent's run. A user's own change goes through `CheckpointManager.userChange`
 * instead, or a rewind of the agent would discard it: only the agent's write
 * planes may call them.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const AGENT_PLANES = ["agent", "checkpoints", "diagnostics", "tools"];
const USER_WRITE_MODULES = ["tools/workspace/workspace-user-write.ts"];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(abs);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [abs] : [];
  });
}

const AGENT_RECORD_CALLS = new Set(["recordBeforeWrite", "moveSubject", "removeSubject"]);

function callsAgentRecord(abs: string): boolean {
  const source = ts.createSourceFile(abs, readFileSync(abs, "utf8"), ts.ScriptTarget.Latest);
  const visit = (node: ts.Node): boolean => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      AGENT_RECORD_CALLS.has(node.expression.name.text)
    ) {
      return true;
    }
    return ts.forEachChild(node, visit) ?? false;
  };
  return visit(source);
}

describe("user writes stay out of the agent's checkpoint run", () => {
  const callers = sourceFiles(SRC_DIR)
    .filter(callsAgentRecord)
    .map((abs) => path.relative(SRC_DIR, abs).split(path.sep).join("/"));

  it("finds the agent's own callers", () => {
    expect(callers).toContain("tools/definitions/handlers/tool-write-plane.ts");
  });

  it("records before a write only from the agent's planes", () => {
    const strays = callers.filter(
      (file) => !AGENT_PLANES.includes(file.split("/")[0]!) || USER_WRITE_MODULES.includes(file)
    );
    expect(strays).toEqual([]);
  });
});
