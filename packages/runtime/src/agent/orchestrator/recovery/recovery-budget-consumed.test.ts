/**
 * A declared recovery limit cannot be ignored silently: `recordRecovery`
 * returns the event whose `allowed` bounds a retry loop, and a call that
 * drops it leaves the stated bound decorative.
 *
 * TypeScript has no `#[must_use]`, and a required `onExhausted` callback is
 * defeated by passing `() => {}` while forcing a rewrite of every call site
 * that reads `.allowed` in an `if`. So the enforceable version enumerates the
 * call sites on the AST and requires each one to consume its result; a new
 * call site that drops it fails on the day it is added.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  REPO_ROOT,
  listProductTsFiles
} from "../../../../../../scripts/release/product-source-scan.mjs";

interface CallSite {
  file: string;
  line: number;
  /** The result is dropped: the call is an expression statement. */
  discarded: boolean;
}

/**
 * `host.recordRecovery(...)`, `this.recordRecovery(...)`, the facade's `recordRecovery(host, ...)`
 * and `spendRecovery(...)`.
 */
function isRecordRecoveryCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (ts.isIdentifier(callee) && callee.text === "spendRecovery") return true;
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === "recordRecovery") {
    return (
      callee.expression.kind === ts.SyntaxKind.ThisKeyword ||
      (ts.isIdentifier(callee.expression) && callee.expression.text === "host")
    );
  }
  const [first] = node.arguments;
  return (
    ts.isIdentifier(callee) &&
    callee.text === "recordRecovery" &&
    first !== undefined &&
    ts.isIdentifier(first) &&
    first.text === "host"
  );
}

/** True when nothing consumes the value: only `await` / parentheses / `void` sit between the call and its statement. */
function isDiscarded(node: ts.Node): boolean {
  let current: ts.Node = node;
  while (
    ts.isAwaitExpression(current.parent) ||
    ts.isParenthesizedExpression(current.parent) ||
    ts.isVoidExpression(current.parent)
  ) {
    current = current.parent;
  }
  return ts.isExpressionStatement(current.parent);
}

function callSites(fileName: string, source: string): CallSite[] {
  if (!source.includes("recordRecovery") && !source.includes("spendRecovery")) return [];
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const sites: CallSite[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isRecordRecoveryCall(node)) {
      sites.push({
        file: path.relative(REPO_ROOT, fileName),
        line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
        discarded: isDiscarded(node)
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return sites;
}

describe("every recordRecovery call site reads its verdict", () => {
  const sites = listProductTsFiles()
    .filter((file) => file.split(path.sep).join("/").includes("packages/runtime/src/"))
    .flatMap((file) => callSites(file, readFileSync(file, "utf8")));

  it("finds the call sites at all (the scan must not silently break)", () => {
    expect(sites.length).toBeGreaterThan(10);
  });

  it("no call site discards the RecoveryEvent", () => {
    const discarded = sites
      .filter((site) => site.discarded)
      .map((site) => `${site.file}:${site.line}`);
    expect(
      discarded,
      "declared a recovery limit and dropped `allowed` — the limit bounds nothing"
    ).toEqual([]);
  });

  it("tells a consumed result from a dropped one", () => {
    const source = [
      "const a = host.recordRecovery(e, 3);",
      "if ((await this.recordRecovery(e, 3)).allowed) go();",
      "return recordRecovery(host, e, 3);",
      "host.recordRecovery(e, 3);",
      "await host.recordRecovery(e, 3);",
      "void recordRecovery(host, e, 3);",
      "return spendRecovery(host, budget, e);",
      "spendRecovery(host, budget, e);"
    ].join("\n");
    expect(callSites("a.ts", source).map((site) => site.discarded)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      false,
      true
    ]);
  });
});
