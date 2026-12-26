/**
 * Observe/ratchet helper for type-aware ESLint (Phase 3B).
 * Counts findings by rule; fails only when a ratcheted rule grows past baseline.
 */

import ts from "typescript";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASELINE_PATH = path.join(ROOT, "scripts/release/type-aware-lint-baseline.json");

/** High-risk rules that fail CI on growth. Others stay observe-only. */
const RATCHETED_RULES = [
  "@typescript-eslint/no-floating-promises",
  "@typescript-eslint/no-misused-promises"
];

/**
 * CQR-06: category guard. Findings in these rules may not GROW even when the
 * total shrinks — the audit showed `no-unsafe-member-access` rising 315→327
 * while the overall count fell, which a total-only ratchet cannot see.
 */
const CATEGORY_GUARDED_RULES = [
  "@typescript-eslint/no-unsafe-member-access",
  "@typescript-eslint/no-unsafe-assignment",
  "@typescript-eslint/no-unsafe-call",
  "@typescript-eslint/no-unsafe-argument",
  "@typescript-eslint/no-unsafe-return"
];

/**
 * Rules that may neither grow nor linger: a baseline row whose finding is gone
 * must be removed, so the class only shrinks (`staleBaselineRows`).
 */
const SHRINK_ONLY_RULES = [
  "@typescript-eslint/no-base-to-string",
  "@typescript-eslint/no-unnecessary-type-assertion",
  "@typescript-eslint/require-await"
];

const ALL_GUARDED_RULES = [...RATCHETED_RULES, ...CATEGORY_GUARDED_RULES, ...SHRINK_ONLY_RULES];
/**
 * Heap for the type-aware ESLint child. Node's default limit scales with host
 * memory (about 2 GB on the CI runner) and the whole-program run needs more.
 * @provenance measured — peak RSS 3.6 GB over runtime + cli + core (macOS); ~1.7× headroom.
 */
const ESLINT_HEAP_MB = 6144;

function runTypeAwareLint() {
  const started = Date.now();
  const result = spawnSync(
    "npx",
    [
      "eslint",
      "-c",
      "eslint.typeaware.config.mjs",
      "packages/runtime/src",
      "packages/host/src",
      "packages/core/src",
      "-f",
      "json"
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env: {
        ...process.env,
        NODE_OPTIONS:
          `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=${ESLINT_HEAP_MB}`.trim()
      }
    }
  );
  const durationMs = Date.now() - started;
  const reports = parseLintOutput(result);
  /** @type {Record<string, number>} */
  const byRule = {};
  let total = 0;
  for (const file of reports) {
    for (const msg of file.messages ?? []) {
      if (!msg.ruleId) continue;
      byRule[msg.ruleId] = (byRule[msg.ruleId] ?? 0) + 1;
      total += 1;
    }
  }
  return {
    byRule,
    total,
    durationMs,
    fingerprints: findingFingerprints(reports, ROOT, ALL_GUARDED_RULES),
    exitCode: result.status ?? 1
  };
}

/** Distinguish normal rule findings from a broken ESLint invocation. */
export function parseLintOutput(result) {
  let reports;
  try {
    reports = JSON.parse(result.stdout || "");
  } catch {
    throw new Error(
      `type-aware eslint did not emit JSON: ${result.stderr || result.stdout || "empty output"}`
    );
  }
  if (!Array.isArray(reports)) throw new Error("type-aware eslint JSON output must be an array");
  if (
    reports.some(
      (file) => !file || typeof file.filePath !== "string" || !Array.isArray(file.messages)
    )
  ) {
    throw new Error("type-aware eslint emitted an invalid file report");
  }
  const messages = reports.flatMap((file) => file.messages);
  const hasRuleFinding = messages.some((message) => typeof message?.ruleId === "string");
  const hasFatalFinding =
    reports.some((file) => file.fatalErrorCount > 0) ||
    messages.some((message) => {
      if (!message || message.fatal === true) return true;
      // ESLint emits non-rule warnings for unused disable directives; these are not parser failures.
      const nonRuleWarning =
        message.ruleId === null && message.severity === 1 && typeof message.message === "string";
      return typeof message.ruleId !== "string" && !nonRuleWarning;
    });
  // Exit 1 can mean ordinary lint debt; exit 2, signals and partial parser output cannot.
  if (
    result.error ||
    result.signal ||
    hasFatalFinding ||
    (result.status !== 0 && !(result.status === 1 && hasRuleFinding))
  ) {
    throw new Error(
      `type-aware eslint failed before producing usable findings: ${result.error?.message ?? result.stderr ?? "non-zero exit"}`
    );
  }
  return reports;
}

function loadBaseline() {
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Pure regression evaluation (CQR-06): guarded rules fail on ANY growth over
 * baseline — a falling total cannot mask growth inside a guarded category.
 * Exported for tests; `main` wires the real baseline file around it.
 */
export function evaluateRegressions(currentByRule, baselineByRule, guardedRules) {
  const regressions = [];
  for (const rule of guardedRules) {
    const current = currentByRule[rule] ?? 0;
    const allowed = baselineByRule?.[rule] ?? 0;
    if (current > allowed) {
      regressions.push(`${rule}: ${current} > baseline ${allowed}`);
    }
  }
  return regressions;
}

/** Token identity ignores comments/line drift but preserves literal content. */
export function sourceIdentity(source) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    source
  );
  const tokens = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    tokens.push([kind, scanner.getTokenText()]);
  }
  return createHash("sha256").update(JSON.stringify(tokens)).digest("hex");
}

/** Named lexical owners prevent an identical statement moving to another scope unnoticed. */
export function enclosingScope(node, tree) {
  const owners = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      (ts.isFunctionDeclaration(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isClassDeclaration(parent) ||
        ts.isVariableDeclaration(parent) ||
        ts.isPropertyAssignment(parent)) &&
      parent.name
    ) {
      owners.unshift(parent.name.getText(tree));
    }
  }
  return owners;
}

/** Multiset by file, rule, and enclosing statement; no cross-file fuzzy matching. */
export function findingFingerprints(reports, root, guardedRules) {
  const counts = {};
  for (const report of reports) {
    const messages = report.messages.filter((message) => guardedRules.includes(message.ruleId));
    if (!messages.length) continue;
    const source = report.source ?? readFileSync(report.filePath, "utf8");
    const tree = ts.createSourceFile(report.filePath, source, ts.ScriptTarget.Latest, true);
    for (const message of messages) {
      const position = tree.getPositionOfLineAndCharacter(message.line - 1, message.column - 1);
      let enclosing = tree;
      function visit(node) {
        if (node.getStart(tree) <= position && node.end > position) {
          if (ts.isStatement(node) && !ts.isBlock(node)) enclosing = node;
          ts.forEachChild(node, visit);
        }
      }
      visit(tree);
      const file = path.relative(root, report.filePath).split(path.sep).join("/");
      const key = JSON.stringify([
        file,
        message.ruleId,
        sourceIdentity(JSON.stringify(enclosingScope(enclosing, tree)) + enclosing.getText(tree))
      ]);
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

export function fingerprintRegressions(current, baseline, renames = {}) {
  if (!baseline || typeof baseline !== "object")
    return ["Missing finding identities; migrate the reviewed baseline first."];
  const allowed = {};
  for (const [key, count] of Object.entries(baseline)) {
    const [file, rule, identity] = JSON.parse(key);
    const mapped = JSON.stringify([renames[file] ?? file, rule, identity]);
    allowed[mapped] = (allowed[mapped] ?? 0) + count;
  }
  return Object.entries(current)
    .filter(([key, count]) => count > (allowed[key] ?? 0))
    .map(([key, count]) => `new finding ${key}: ${count} > ${allowed[key] ?? 0}`);
}

/**
 * Baseline rows of the shrink-only rules that the tree no longer produces (or
 * produces less often): the row must be lowered so the allowance cannot be
 * spent on a new finding of the same shape later.
 */
export function staleBaselineRows(current, baseline, rules = SHRINK_ONLY_RULES) {
  if (!baseline || typeof baseline !== "object") return [];
  return Object.entries(baseline)
    .filter(([key, count]) => {
      const [, rule] = JSON.parse(key);
      return rules.includes(rule) && (current[key] ?? 0) < count;
    })
    .map(([key, count]) => `stale baseline row ${key}: ${current[key] ?? 0} < ${count}`);
}

function main() {
  const writeBaseline = process.argv.includes("--write-baseline");
  const stats = runTypeAwareLint();
  const artifact = {
    schemaVersion: 2,
    mode: writeBaseline ? "baseline" : "ratchet",
    generatedAt: new Date().toISOString(),
    durationMs: stats.durationMs,
    total: stats.total,
    fingerprints: stats.fingerprints,
    byRule: Object.fromEntries(Object.entries(stats.byRule).sort(([a], [b]) => a.localeCompare(b))),
    ratchetedRules: RATCHETED_RULES,
    categoryGuardedRules: CATEGORY_GUARDED_RULES,
    shrinkOnlyRules: SHRINK_ONLY_RULES
  };

  mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
  if (writeBaseline) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
    console.log(`Wrote ${BASELINE_PATH} total=${artifact.total} durationMs=${artifact.durationMs}`);
    return;
  }

  const baseline = loadBaseline();
  if (!baseline) {
    console.error(`Missing baseline at ${BASELINE_PATH}; run with --write-baseline first.`);
    process.exitCode = 1;
    return;
  }

  const regressions = [
    ...evaluateRegressions(artifact.byRule, baseline.byRule, ALL_GUARDED_RULES),
    ...fingerprintRegressions(artifact.fingerprints, baseline.fingerprints),
    ...staleBaselineRows(artifact.fingerprints, baseline.fingerprints)
  ];

  console.log(
    JSON.stringify(
      {
        durationMs: artifact.durationMs,
        total: artifact.total,
        baselineTotal: baseline.total,
        regressions
      },
      null,
      2
    )
  );
  if (regressions.length > 0) {
    for (const line of regressions) console.error(`ratchet fail: ${line}`);
    process.exitCode = 1;
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === path.resolve(fileURLToPath(import.meta.url))) main();
