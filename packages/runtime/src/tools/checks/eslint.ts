/**
 * The ESLint check, whole-project and per written file.
 */

import path from "node:path";

import { sizedCheckBounds } from "../check-size-deadline.js";
import { hasEslintConfig } from "../project-tooling-probe.js";
import { resolveNodeBin } from "../project-test-binaries.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  CHECK_CEILING_MS,
  QUICK_CHECK_CEILING_MS,
  QUICK_LINT_TIMEOUT_MS,
  SPAWN_TIMEOUT_MS,
  checkDeadline,
  runCommand,
  timedCheck,
  truncateOutput,
  unavailableCheck,
  type LintCheckResult
} from "./check-common.js";

/**
 * Per-write quick lint is a hot path, so it only spends a spawn on files ESLint
 * is the standard linter for; the explicit-target check in `runEslint` lets
 * ESLint itself decide what is lintable.
 */
function isQuickLintablePath(relativePath: string): boolean {
  return /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i.test(relativePath);
}

interface EslintMessage {
  ruleId: string | null;
  severity: number;
  fatal?: boolean;
  message: string;
  line?: number;
  column?: number;
}

interface EslintFileResult {
  filePath: string;
  messages: EslintMessage[];
}

function parseEslintJson(stdout: string): EslintFileResult[] | null {
  if (!stdout.trim().startsWith("[")) return null;
  try {
    const parsed: unknown = JSON.parse(stdout);
    return Array.isArray(parsed) ? (parsed as EslintFileResult[]) : null;
  } catch (error) {
    noteSuppressedError("eslint-check.parseEslintJson", error, "probe");
    return null;
  }
}

/**
 * ESLint reports a target it will not lint (no matching config, ignore
 * pattern) as a lone rule-less warning on that file. Such a file was not
 * linted — it is not a finding and not a pass.
 */
function isUnlintedFile(file: EslintFileResult): boolean {
  const [only] = file.messages;
  return (
    file.messages.length === 1 && only!.ruleId === null && only!.severity === 1 && !only!.fatal
  );
}

function renderEslintFindings(files: EslintFileResult[], workspaceRoot: string): string {
  const lines: string[] = [];
  for (const file of files) {
    const rel = path.relative(workspaceRoot, file.filePath) || file.filePath;
    for (const m of file.messages) {
      const where = `${rel}:${m.line ?? 0}:${m.column ?? 0}`;
      lines.push(
        `${where} ${m.severity === 2 ? "error" : "warning"} ${m.message}${m.ruleId ? ` (${m.ruleId})` : ""}`
      );
    }
  }
  return lines.join("\n");
}

function interpretEslintRun(
  result: { code: number; stdout: string; stderr: string },
  workspaceRoot: string
): LintCheckResult {
  const files = parseEslintJson(result.stdout);
  if (files && result.code === 0 && files.every(isUnlintedFile)) {
    return {
      check: "eslint",
      success: true,
      skipped: true,
      skipReason: "eslint matched no lintable files",
      notApplicable: true,
      output: "",
      durationMs: 0
    };
  }
  const text = files
    ? renderEslintFindings(
        files.filter((file) => !isUnlintedFile(file)),
        workspaceRoot
      )
    : `${result.stdout}\n${result.stderr}`.trim();
  return {
    check: "eslint",
    success: result.code === 0,
    output: truncateOutput(text) || "(no output)",
    durationMs: 0
  };
}

export async function runEslint(workspaceRoot: string, paths?: string[]): Promise<LintCheckResult> {
  return timedCheck("eslint", async () => {
    if (!hasEslintConfig(workspaceRoot)) {
      return {
        check: "eslint",
        success: true,
        skipped: true,
        skipReason: "no eslint config",
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }
    const targetPaths = paths === undefined ? ["."] : paths;
    const localEslint = resolveNodeBin(workspaceRoot, "eslint");
    if (!localEslint) {
      return {
        check: "eslint",
        success: true,
        skipped: true,
        skipReason: "eslint is not installed — run the dependency install",
        unavailable: true,
        output: "",
        durationMs: 0
      };
    }
    // No --max-warnings: ESLint's exit code is already the severity verdict —
    // errors fail (exit 1), a config error fails (exit 2), warnings alone pass
    // and ride in the output for review. Forcing warnings to fail made
    // advisory rules hard blockers.
    const lintArgs = [...targetPaths, "--no-error-on-unmatched-pattern", "--format", "json"];
    const size = await sizedCheckBounds(workspaceRoot, paths, SPAWN_TIMEOUT_MS, CHECK_CEILING_MS);
    const outcome = await runCommand(
      localEslint,
      lintArgs,
      workspaceRoot,
      checkDeadline("eslint", size.priorMs, size.ceilingMs, size.sizeClass)
    );
    const result = outcome.result;
    if (!result) return unavailableCheck("eslint", "eslint", outcome);
    return interpretEslintRun(result, workspaceRoot);
  });
}

export async function runQuickLintOnFile(
  workspaceRoot: string,
  relativePath: string
): Promise<string | null> {
  if (!isQuickLintablePath(relativePath)) return null;
  if (!hasEslintConfig(workspaceRoot)) return null;

  const localEslint = resolveNodeBin(workspaceRoot, "eslint");
  if (!localEslint) return null;
  // Same verdict as runEslint: exit code only — errors (exit 1) produce a
  // follow-up, warnings alone (exit 0) return null.
  const lintArgs = [relativePath, "--no-error-on-unmatched-pattern"];
  const { result } = await runCommand(
    localEslint,
    lintArgs,
    workspaceRoot,
    checkDeadline("eslint-quick", QUICK_LINT_TIMEOUT_MS, QUICK_CHECK_CEILING_MS)
  );
  if (!result || result.code === 0) return null;
  const output = truncateOutput(`${result.stdout}\n${result.stderr}`.trim());
  return output || null;
}
