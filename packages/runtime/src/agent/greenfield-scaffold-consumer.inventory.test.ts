/**
 * Scaffold checks flow through the consumer matrix (`harnessStrictness`,
 * `scaffoldEstablished`), never through an ad-hoc
 * `greenfieldMode && !stackBootstrapped` fork.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";

/** The identifier a (possibly property-accessed) operand ends in, behind any `!` / parentheses. */
function operandName(node: ts.Expression): { name: string; negated: boolean } | null {
  let negated = false;
  let current: ts.Expression = node;
  for (;;) {
    if (ts.isParenthesizedExpression(current)) current = current.expression;
    else if (
      ts.isPrefixUnaryExpression(current) &&
      current.operator === ts.SyntaxKind.ExclamationToken
    ) {
      negated = !negated;
      current = current.operand;
    } else break;
  }
  if (ts.isIdentifier(current)) return { name: current.text, negated };
  if (ts.isPropertyAccessExpression(current)) return { name: current.name.text, negated };
  return null;
}

function conjuncts(node: ts.Expression, out: ts.Expression[] = []): ts.Expression[] {
  if (ts.isParenthesizedExpression(node)) return conjuncts(node.expression, out);
  if (isAnd(node)) {
    conjuncts(node.left, out);
    conjuncts(node.right, out);
  } else out.push(node);
  return out;
}

function isAnd(node: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  );
}

function isInsideConjunction(node: ts.Node): boolean {
  let parent = node.parent;
  while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return parent !== undefined && isAnd(parent);
}

/** Lines of every `&&` chain that holds `greenfieldMode` and `!stackBootstrapped` together. */
function rawScaffoldForks(fileName: string, source: string): number[] {
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (isAnd(node) && !isInsideConjunction(node)) {
      const operands = conjuncts(node).map(operandName);
      const greenfield = operands.some(
        (operand) => operand?.name === "greenfieldMode" && !operand.negated
      );
      const unbootstrapped = operands.some(
        (operand) => operand?.name === "stackBootstrapped" && operand.negated
      );
      if (greenfield && unbootstrapped) {
        lines.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return lines;
}

describe("greenfield scaffold consumer matrix inventory", () => {
  it("uses no raw greenfieldMode && !stackBootstrapped fork in product code", () => {
    const hits: string[] = [];
    for (const file of listProductTsFiles()) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("stackBootstrapped")) continue;
      for (const line of rawScaffoldForks(file, source)) {
        hits.push(`${path.relative(REPO_ROOT, file)}:${line}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("recognizes the fork however it is spelled", () => {
    for (const expression of [
      "greenfieldMode && !stackBootstrapped",
      "!stackBootstrapped && greenfieldMode",
      "ctx.greenfieldMode && !ctx.stackBootstrapped",
      "ready && (greenfieldMode && !loopCtx.stackBootstrapped)"
    ]) {
      expect(rawScaffoldForks("a.ts", `const x = ${expression};`), expression).toHaveLength(1);
    }
    for (const expression of [
      "greenfieldMode && stackBootstrapped",
      "!greenfieldMode && !stackBootstrapped",
      "greenfieldMode || !stackBootstrapped"
    ]) {
      expect(rawScaffoldForks("a.ts", `const x = ${expression};`), expression).toEqual([]);
    }
  });
});
