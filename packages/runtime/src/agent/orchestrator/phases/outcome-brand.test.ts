import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import {
  allNodes,
  calls,
  lineOf,
  parseSource,
  typeAssertions
} from "../../../../../../scripts/release/source-ast.mjs";
import type { TurnOutcome } from "./types.js";

// packages/runtime/src/agent
const AGENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const OUTCOME_CAST = /^(?:CompletedTurn|TurnOutcome|StreamTurnOutcome)\b/;

const ALLOWLIST = new Set([
  "orchestrator/phases/complete-turn.ts",
  "orchestrator/phases/complete-turn.test.ts",
  "orchestrator/phases/outcome-brand.test.ts"
]);

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (full.endsWith(".ts")) yield full;
  }
}

/** Lines where a `kind: "<literal>"` property is assigned or declared in code. */
function kindLiteralLines(sf: ts.SourceFile, literal: string): number[] {
  return allNodes(sf)
    .filter((node) => {
      if (!ts.isPropertyAssignment(node) && !ts.isPropertySignature(node)) return false;
      if (!ts.isIdentifier(node.name) || node.name.text !== "kind") return false;
      const value = ts.isPropertyAssignment(node) ? node.initializer : node.type;
      if (!value) return false;
      if (ts.isStringLiteralLike(value)) return value.text === literal;
      return (
        ts.isLiteralTypeNode(value) &&
        ts.isStringLiteralLike(value.literal) &&
        value.literal.text === literal
      );
    })
    .map((node) => lineOf(sf, node));
}

function castsTo(sf: ts.SourceFile, names: RegExp): boolean {
  return typeAssertions(sf).some(({ type }) => names.test(type));
}

/** True when a `recordRecovery(…)` call passes `Infinity` or `Number.MAX_SAFE_INTEGER` anywhere in its arguments. */
function hasUnboundedRecoveryLimit(sf: ts.SourceFile): boolean {
  const isUnbounded = (node: ts.Node): boolean =>
    (ts.isIdentifier(node) && node.text === "Infinity") ||
    (ts.isPropertyAccessExpression(node) &&
      node.name.text === "MAX_SAFE_INTEGER" &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Number");
  const anyInside = (node: ts.Node): boolean =>
    isUnbounded(node) || ts.forEachChild(node, (child) => anyInside(child) || undefined) === true;
  return calls(sf, "recordRecovery").some(({ node }) => node.arguments.some(anyInside));
}

/** `<…>.recoveryEngine.resetBudget(…)` / `.attempt(…)` — budget bookkeeping that belongs to the recovery facade. */
function callsRecoveryEngineDirectly(sf: ts.SourceFile): boolean {
  return calls(sf).some(({ node }) => {
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee)) return false;
    if (callee.name.text !== "resetBudget" && callee.name.text !== "attempt") return false;
    const owner = callee.expression;
    return (
      (ts.isIdentifier(owner) && owner.text === "recoveryEngine") ||
      (ts.isPropertyAccessExpression(owner) && owner.name.text === "recoveryEngine")
    );
  });
}

/** `throw new Error("Agent stopped …" | "Mokun paused …")` — a harness budget stop thrown instead of returned. */
function throwsHarnessStop(sf: ts.SourceFile): boolean {
  return allNodes(sf).some((node) => {
    if (!ts.isThrowStatement(node) || !ts.isNewExpression(node.expression)) return false;
    const { expression: ctor, arguments: args } = node.expression;
    const [message] = args ?? [];
    const lead = !message
      ? ""
      : ts.isStringLiteralLike(message)
        ? message.text
        : ts.isTemplateExpression(message)
          ? message.head.text
          : "";
    return (
      ts.isIdentifier(ctor) &&
      ctor.text === "Error" &&
      /^(?:Agent|Mokun) (?:stopped|paused)/.test(lead)
    );
  });
}

function oversizedRecoveryLimitCalls(file: string, source: string): string[] {
  const tree = parseSource(source, file);
  const offenders: string[] = [];
  for (const { node, line } of calls(tree, "recordRecovery")) {
    // host.recordRecovery(input, limit) and recovery-facade
    // recordRecovery(host, input, limit) share this one inventory check.
    const memberCall = ts.isPropertyAccessExpression(node.expression);
    const limitArgument = node.arguments[memberCall ? 1 : 2];
    if (limitArgument && ts.isNumericLiteral(limitArgument)) {
      const limit = Number(limitArgument.text.replaceAll("_", ""));
      if (limit > 64) offenders.push(`${file}:${line} (${limit})`);
    }
  }
  return offenders;
}

describe("outcome brand (docs §15.1/§16.1)", () => {
  it("constructs the complete outcome only inside complete-turn.ts", () => {
    const offenders: string[] = [];
    for (const file of walk(AGENT_ROOT)) {
      const rel = path.relative(AGENT_ROOT, file).split(path.sep).join("/");
      if (ALLOWLIST.has(rel)) continue;
      const sf = parseSource(readFileSync(file, "utf8"), file);
      if (kindLiteralLines(sf, "complete").length > 0) offenders.push(rel);
      if (castsTo(sf, OUTCOME_CAST)) offenders.push(`${rel} (forbidden outcome cast)`);
    }
    expect(offenders).toEqual([]);
  });

  it("rejects a bare literal at the type level", () => {
    const forbidden = (): TurnOutcome => {
      // @ts-expect-error a bare literal must not satisfy the branded outcome
      return { kind: "complete" };
    };
    expect(typeof forbidden).toBe("function");
  });
});

it("keeps retries branded and recovery budgets finite", () => {
  const retryLiteralOffenders: string[] = [];
  const unboundedBudgetOffenders: string[] = [];
  const oversizedBudgetOffenders: string[] = [];
  const directEngineOffenders: string[] = [];
  for (const file of walk(AGENT_ROOT)) {
    const rel = path.relative(AGENT_ROOT, file).split(path.sep).join("/");
    if (rel.endsWith(".test.ts")) continue;
    const text = readFileSync(file, "utf8");
    const sf = parseSource(text, file);
    if (
      !rel.endsWith("orchestrator/phases/complete-turn.ts") &&
      kindLiteralLines(sf, "retry_turn").length > 0
    ) {
      retryLiteralOffenders.push(rel);
    }
    if (hasUnboundedRecoveryLimit(sf)) unboundedBudgetOffenders.push(rel);
    oversizedBudgetOffenders.push(...oversizedRecoveryLimitCalls(rel, text));
    if (
      callsRecoveryEngineDirectly(sf) &&
      !rel.endsWith("orchestrator/recovery/recovery-facade.ts")
    ) {
      directEngineOffenders.push(rel);
    }
  }
  expect(retryLiteralOffenders).toEqual([]);
  expect(unboundedBudgetOffenders).toEqual([]);
  expect(oversizedBudgetOffenders).toEqual([]);
  expect(directEngineOffenders).toEqual([]);
});

it("recognizes each scanned shape in code and ignores it in comments and strings", () => {
  const parse = (text: string): ts.SourceFile => parseSource(text, "synthetic.ts");
  expect(kindLiteralLines(parse('const a = { kind: "complete" };'), "complete")).toEqual([1]);
  expect(kindLiteralLines(parse('type A = { kind: "complete" };'), "complete")).toEqual([1]);
  expect(
    kindLiteralLines(parse('// kind: "complete"\nconst note = \'kind: "complete"\';'), "complete")
  ).toEqual([]);
  expect(castsTo(parse("const a = x as CompletedTurn;"), OUTCOME_CAST)).toBe(true);
  expect(castsTo(parse("// x as CompletedTurn"), OUTCOME_CAST)).toBe(false);
  expect(hasUnboundedRecoveryLimit(parse("host.recordRecovery(e, Infinity);"))).toBe(true);
  expect(
    hasUnboundedRecoveryLimit(parse("recordRecovery(host, e, Number.MAX_SAFE_INTEGER);"))
  ).toBe(true);
  expect(hasUnboundedRecoveryLimit(parse("host.recordRecovery(e, 3); const x = Infinity;"))).toBe(
    false
  );
  expect(callsRecoveryEngineDirectly(parse("host.recoveryEngine.attempt(i, 1);"))).toBe(true);
  expect(callsRecoveryEngineDirectly(parse("recoveryEngine.resetBudget(k);"))).toBe(true);
  expect(callsRecoveryEngineDirectly(parse("// recoveryEngine.attempt(i)"))).toBe(false);
  expect(throwsHarnessStop(parse('throw new Error("Agent stopped: budget");'))).toBe(true);
  expect(throwsHarnessStop(parse("throw new Error(`Mokun paused ${why}`);"))).toBe(true);
  expect(throwsHarnessStop(parse('throw new Error("unrelated");'))).toBe(false);
});

it("detects oversized numeric recovery limits at both existing call shapes", () => {
  expect(
    oversizedRecoveryLimitCalls(
      "synthetic.ts",
      "recordRecovery(host, input, 65); host.recordRecovery(input, 1_000); host.recordRecovery(input, 64);"
    )
  ).toEqual(["synthetic.ts:1 (65)", "synthetic.ts:1 (1000)"]);
});

it("mints progress retries only where real work happened", () => {
  // `continueAfterProgress` skips the budget, so it may only be called where
  // tools ran or sub-agents ran. Thinking-only continuations are heuristic
  // retries and must spend a finite submit budget. A message the user steered
  // in is new input, not a retry: finalize-turn continues with it. Every discard / redirect /
  // refresh also uses `retryAfterRecovery(event)` instead. A new entry here
  // needs a reason in the constructor's doc comment.
  const PROGRESS_SITES: Record<string, number> = {
    "orchestrator/phases/execute-tools.ts": 1,
    "orchestrator/phases/execute-tools-post-batch.ts": 1,
    "orchestrator/phases/finalize-turn.ts": 1
  };
  const counts: Record<string, number> = {};
  for (const file of walk(AGENT_ROOT)) {
    const rel = path.relative(AGENT_ROOT, file).split(path.sep).join("/");
    if (rel.endsWith(".test.ts") || rel.endsWith("orchestrator/phases/complete-turn.ts")) continue;
    const hits = calls(parseSource(readFileSync(file, "utf8"), file), "continueAfterProgress");
    if (hits.length > 0) counts[rel] = hits.length;
  }
  expect(counts).toEqual(PROGRESS_SITES);
});

it("does not throw harness budget stops from phase or post-effect code", () => {
  // Budget exhaustion ends as a `blocked` completeTurn soft-stop. A throw is
  // classified as a failed run by run-loop and drops the draft, so neither the
  // phase spine nor the post-effect clusters it delegates to may throw one.
  const orchestratorRoot = path.join(AGENT_ROOT, "orchestrator");
  const files = [
    ...walk(path.join(orchestratorRoot, "phases")),
    ...readdirSync(path.join(orchestratorRoot, "tool-call"))
      .filter((entry) => /^tool-call-post-effects.*\.ts$/.test(entry))
      .map((entry) => path.join(orchestratorRoot, "tool-call", entry))
  ];
  expect(files.some((file) => file.endsWith("tool-call-post-effects-loop-failure.ts"))).toBe(true);
  const offenders: string[] = [];
  for (const file of files) {
    if (file.endsWith(".test.ts")) continue;
    const rel = path.relative(AGENT_ROOT, file).split(path.sep).join("/");
    if (throwsHarnessStop(parseSource(readFileSync(file, "utf8"), file))) offenders.push(rel);
  }
  expect(offenders).toEqual([]);
});
