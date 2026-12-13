import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Discarded command results that are reviewed and kept. `file:method` -> why.
 * A new row needs a reason a refused action may stay unreported.
 */
const ALLOWED_DISCARDS: Record<string, string> = {
  "app/chat-pane-node.tsx:setFolderIndexPaused":
    "owned by FX-2 (chat pane); a snapshot re-reads the pause state"
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !path.includes("/test/")
      ? [path]
      : [];
  });
}

/** `chatStore.execute(...)` / `store.command(...)` (also `this.chatStore`). */
function commandCallMethod(node: ts.CallExpression): string | null {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  if (callee.name.text !== "execute" && callee.name.text !== "command") return null;
  const receiver = ts.isPropertyAccessExpression(callee.expression)
    ? callee.expression.name.text
    : ts.isIdentifier(callee.expression)
      ? callee.expression.text
      : "";
  if (receiver !== "chatStore" && receiver !== "store") return null;
  const first = node.arguments[0];
  return first && ts.isStringLiteralLike(first) ? first.text : "(dynamic)";
}

function isDiscarded(node: ts.Node): boolean {
  let current: ts.Node = node;
  while (
    ts.isParenthesizedExpression(current.parent) ||
    ts.isAwaitExpression(current.parent) ||
    ts.isNonNullExpression(current.parent)
  ) {
    current = current.parent;
  }
  return ts.isExpressionStatement(current.parent) || ts.isVoidExpression(current.parent);
}

function discardedCommands(): string[] {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true
    );
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const method = commandCallMethod(node);
        if (method !== null && isDiscarded(node)) {
          found.push(`${relative(SRC, file)}:${method}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe("command outcome inventory", () => {
  it("no chatStore.execute / .command result is discarded outside the reviewed list", () => {
    const unreviewed = discardedCommands().filter((site) => !(site in ALLOWED_DISCARDS));
    expect(unreviewed).toEqual([]);
  });

  it("the allow-list holds no stale row", () => {
    const found = new Set(discardedCommands());
    expect(Object.keys(ALLOWED_DISCARDS).filter((site) => !found.has(site))).toEqual([]);
  });
});
