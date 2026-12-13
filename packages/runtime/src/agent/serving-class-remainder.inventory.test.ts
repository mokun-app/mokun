/**
 * The remaining `local_fragile` branches are contracts (grammar /
 * structured-tool / scaffold tier / evidence tightness), not a thinner schema
 * block and not a second personality: every serving-class fork lives in a
 * named strictness owner, and every sanctioned difference is one row of the
 * matrix below.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";
import {
  armsModelTextHeuristics,
  designSkillsServeChat,
  RECOVERY_MODE_CLASSIFICATION,
  resolveEffectiveStrictness,
  resolveReasoningOnlyRetryLimits,
  resolveSubAgentExploreBudgetForServingClass,
  shouldArmRecoveryMode,
  shouldUseAdvisoryProjectMapLayout
} from "./harness-strictness.js";
import type { ServingClass } from "./task-harness-types.js";

const SERVING_CLASSES = new Set(["local_fragile", "local_capable", "hosted"]);

/** Modules (by base name) that own a direct serving-class branch. */
const DIRECT_SERVING_CLASS_OWNERS =
  /^(?:harness-strictness[\w-]*|edit-recovery-policy|steering-render|model-runtime-profile)\.tsx?$/;

const D4_OWNER_HELPERS = [
  "armsModelTextHeuristics",
  "resolveReasoningOnlyRetryLimits",
  "shouldUseAdvisoryProjectMapLayout",
  "resolveSubAgentExploreBudgetForServingClass",
  "designSkillsServeChat",
  "shouldArmRecoveryMode"
];

function lastName(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return undefined;
}

function isServingClassLiteral(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) && SERVING_CLASSES.has(node.text);
}

const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken
]);

/** Direct serving-class branches (comparisons and switch cases) and the helper names a source calls. */
function servingClassUse(
  fileName: string,
  source: string
): { forks: number[]; calls: Set<string> } {
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const forks: number[] = [];
  const calls = new Set<string>();
  const lineOf = (node: ts.Node): number =>
    tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind)) {
      const { left, right } = node;
      if (
        (lastName(left) === "servingClass" && isServingClassLiteral(right)) ||
        (lastName(right) === "servingClass" && isServingClassLiteral(left))
      ) {
        forks.push(lineOf(node));
      }
    } else if (
      ts.isCaseClause(node) &&
      isServingClassLiteral(node.expression) &&
      ts.isSwitchStatement(node.parent.parent) &&
      lastName(node.parent.parent.expression) === "servingClass"
    ) {
      forks.push(lineOf(node));
    } else if (ts.isCallExpression(node)) {
      const callee = lastName(node.expression);
      if (callee) calls.add(callee);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { forks, calls };
}

describe("serving-class remainder", () => {
  describe("product sources", () => {
    const analysed = listProductTsFiles()
      .filter((file) => file.split(path.sep).join("/").includes("packages/runtime/src/"))
      .map((file) => {
        const source = readFileSync(file, "utf8");
        const mentionsServingClass = source.includes("servingClass");
        const mentionsHelper = D4_OWNER_HELPERS.some((helper) => source.includes(helper));
        const use =
          mentionsServingClass || mentionsHelper
            ? servingClassUse(file, source)
            : { forks: [], calls: new Set<string>() };
        return { file, ...use };
      });

    it("keeps direct serving-class forks inside named strictness owners", () => {
      const forks = analysed
        .filter(({ file }) => !DIRECT_SERVING_CLASS_OWNERS.test(path.basename(file)))
        .flatMap(({ file, forks: lines }) =>
          lines.map((line) => `${path.relative(REPO_ROOT, file)}:${line}`)
        );
      expect(forks, forks.join("\n")).toEqual([]);
    });

    it("keeps the D4 owner helpers reachable from production call sites", () => {
      const called = new Set(
        analysed
          .filter(({ file }) => path.basename(file) !== "harness-strictness.ts")
          .flatMap(({ calls }) => [...calls])
      );
      expect(D4_OWNER_HELPERS.filter((helper) => !called.has(helper))).toEqual([]);
    });

    it("recognizes a fork however it is spelled", () => {
      for (const code of [
        'if (ctx.servingClass === "local_fragile") run();',
        'const x = hosted ? 1 : taskHarness.servingClass !== "hosted" ? 2 : 3;',
        '"local_capable" == servingClass;',
        'switch (servingClass) { case "hosted": break; }'
      ]) {
        expect(servingClassUse("a.ts", code).forks, code).toHaveLength(1);
      }
      expect(servingClassUse("a.ts", 'const p = { servingClass: "hosted" };').forks).toEqual([]);
    });
  });

  /**
   * Harness-SOTA-Gap D4 (tracker 6.2): every sanctioned serving-class
   * difference of the strictness owner, one row each. A new difference must
   * be added here (and to the owner), never forked at a call site.
   */
  it("pins each D4 serving-class difference of the strictness owner", () => {
    const classes: ServingClass[] = ["local_fragile", "local_capable", "hosted"];
    const matrix = Object.fromEntries(
      classes.map((servingClass) => [
        servingClass,
        {
          fragileBaselineFirstSteer: resolveEffectiveStrictness({
            domain: "guard",
            strictnessClass: "fragile_baseline",
            servingClass,
            steerEmissions: 0
          }),
          fragileBaselineRepeatedSteer: resolveEffectiveStrictness({
            domain: "guard",
            strictnessClass: "fragile_baseline",
            servingClass,
            steerEmissions: 5
          }),
          universal: resolveEffectiveStrictness({
            domain: "guard",
            strictnessClass: "universal",
            servingClass
          }),
          evidenceGatedLive: resolveEffectiveStrictness({
            domain: "guard",
            strictnessClass: "evidence_gated",
            servingClass,
            evidenceLive: true
          }),
          modelTextHeuristics: armsModelTextHeuristics(servingClass),
          reasoningOnlyRetry: resolveReasoningOnlyRetryLimits(servingClass),
          advisoryProjectMap: shouldUseAdvisoryProjectMapLayout(servingClass),
          subAgentExploreBudget: resolveSubAgentExploreBudgetForServingClass(servingClass),
          designSkillsServeChat: designSkillsServeChat(servingClass)
        }
      ])
    );
    expect(matrix).toEqual({
      local_fragile: {
        fragileBaselineFirstSteer: "steer",
        fragileBaselineRepeatedSteer: "enforce",
        universal: "enforce",
        evidenceGatedLive: "enforce",
        modelTextHeuristics: true,
        reasoningOnlyRetry: { window: 32, ceiling: 64 },
        advisoryProjectMap: false,
        subAgentExploreBudget: 3,
        designSkillsServeChat: false
      },
      local_capable: {
        fragileBaselineFirstSteer: "off",
        fragileBaselineRepeatedSteer: "off",
        universal: "enforce",
        evidenceGatedLive: "enforce",
        modelTextHeuristics: false,
        reasoningOnlyRetry: { window: 4, ceiling: 8 },
        advisoryProjectMap: true,
        subAgentExploreBudget: 4,
        designSkillsServeChat: false
      },
      hosted: {
        fragileBaselineFirstSteer: "off",
        fragileBaselineRepeatedSteer: "off",
        universal: "enforce",
        evidenceGatedLive: "enforce",
        modelTextHeuristics: false,
        reasoningOnlyRetry: { window: 4, ceiling: 8 },
        advisoryProjectMap: true,
        subAgentExploreBudget: 4,
        designSkillsServeChat: true
      }
    });
    // An unknown serving class falls back to the fragile contract.
    expect(armsModelTextHeuristics(undefined)).toBe(true);
    expect(resolveReasoningOnlyRetryLimits(undefined)).toEqual({ window: 32, ceiling: 64 });
  });

  it("pins exactly which recovery modes stay off on capable and hosted models", () => {
    const fragileOnly = Object.values(RECOVERY_MODE_CLASSIFICATION)
      .filter((row) => !row.armsOnCapable)
      .map((row) => row.kind)
      .sort();
    expect(fragileOnly).toEqual(
      [
        // D4: exploration policing.
        "discovery_craft",
        "explore_exhausted",
        "modified_read",
        // Workflow heuristics: bootstrap, reproduce-before-edit, verify and churn steering.
        "greenfield_bootstrap",
        "verify_thrash",
        // Pre-D4 fragile contracts (edit / write / text-only recovery).
        "precision_edit",
        "text_only_plan",
        "write_recovery"
      ].sort()
    );
    for (const kind of Object.keys(RECOVERY_MODE_CLASSIFICATION) as Array<
      keyof typeof RECOVERY_MODE_CLASSIFICATION
    >) {
      expect(shouldArmRecoveryMode(kind, "local_fragile"), kind).toBe(true);
      const armsOnCapable = !fragileOnly.includes(kind);
      expect(shouldArmRecoveryMode(kind, "local_capable"), kind).toBe(armsOnCapable);
      expect(shouldArmRecoveryMode(kind, "hosted"), kind).toBe(armsOnCapable);
    }
  });
});
