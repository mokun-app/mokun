/**
 * Nobody writes to a child's `stdin` directly: a child that ends first fails the write, and a
 * stream error without a listener ends the runtime. `childInput` (`utils/child-input.ts`) owns
 * the listener; `process.stdin` is this process's own input and not meant.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function directWrites(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ["write", "end"].includes(node.expression.name.text)
    ) {
      const target = node.expression.expression;
      if (ts.isPropertyAccessExpression(target) && target.name.text === "stdin") {
        const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        found.push(`${file}:${line}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe("writers to a child's stdin", () => {
  it("sees a direct write, optional or not", () => {
    expect(directWrites("a.ts", "child.stdin.end(x);\nrun.child.stdin?.write(y);")).toEqual([
      "a.ts:1",
      "a.ts:2"
    ]);
    expect(directWrites("a.ts", 'childInput(child, "a").end(x);')).toEqual([]);
  });

  it("all go through childInput", async () => {
    const hits: string[] = [];
    for (const directory of ["packages/runtime/src", "packages/host/src"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, directory),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (relative.endsWith(".test.ts") || relative.endsWith(".d.ts")) continue;
        const file = path.posix.join(directory, relative);
        hits.push(...directWrites(file, readFileSync(path.join(ROOT, file), "utf8")));
      }
    }
    expect(hits).toEqual([]);
  });
});
