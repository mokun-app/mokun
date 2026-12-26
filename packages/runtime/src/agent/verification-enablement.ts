/**
 * Verification enablement plane — one structured voice at the done gate,
 * snapshot-ask-aware primary ordering, and outcome-based QA budget fingerprints.
 *
 * Keeps user-ask relevance as *ordering*, never as permission to skip checks.
 */

import type { AutoVerifyCheckResult, HarnessAutoVerifyReport } from "./harness-auto-verify.js";
import {
  buildRecoveryModeMessageResolved,
  buildVerificationBlockedRecoveryMode,
  type RecoveryModeState
} from "./policy/recovery/recovery-mode.js";
import type { ServingClass } from "./task-harness/task-harness-types.js";
import { buildRepairPacket, type RepairPacket } from "./repair-packet.js";
import { defaultCheckRank } from "./verification-check-family.js";
import { RECOVERY_BUDGETS } from "./turn/run/recovery-budgets.js";
import {
  dynamicEvidenceScope,
  RECOVERY_EVIDENCE_SCOPE
} from "./policy/recovery/recovery-evidence-scope.js";

const MAX_OBSERVED = 4;
const MAX_TARGETS = 4;

export interface VerificationBlockerFingerprint {
  /** Stable key for equality / progress checks. */
  key: string;
  checks: string[];
  findingKeys: string[];
}

export type QaBlockerProgress = "first" | "improved" | "same" | "regressed";

export function extractPathFromCheckOutput(output: string): string | undefined {
  const tsc = output.match(/(?:^|[\s"'`(])([A-Za-z0-9_./@-]+\.[A-Za-z0-9]+)\(\d+,\d+\)/);
  if (tsc?.[1]) return tsc[1];
  const eslint = output.match(
    /(?:^|[\s])((?:src|app|lib|packages|components)\/[A-Za-z0-9_./@-]+\.[A-Za-z0-9]+):?\d*/
  );
  if (eslint?.[1]) return eslint[1];
  const generic = output.match(
    /(?:^|[\s])((?:src|app|lib|packages|components)\/[A-Za-z0-9_./@-]+\.[A-Za-z0-9]+)/
  );
  return generic?.[1];
}

/** Nothing failed — the check is unsatisfied only because parts of it did not run. */
export function isNotCheckedOnly(result: AutoVerifyCheckResult): boolean {
  return !result.skipped && !result.success && (result.notChecked?.length ?? 0) > 0;
}

export function fingerprintVerificationBlockers(
  results: readonly AutoVerifyCheckResult[]
): VerificationBlockerFingerprint {
  const failed = results.filter((r) => !r.skipped && !r.success);
  const checks = [...new Set(failed.map((r) => r.check))].sort();
  const findingKeys = [
    ...new Set(
      failed.flatMap((r) =>
        r.findings.length > 0
          ? r.findings.map((f) => `${r.check}:${f.file ?? ""}:${f.message}`)
          : r.notChecked
            ? // The part that did not run, never its reason: a learned deadline or
              // a free-text description may differ between two identical outcomes.
              r.notChecked.map((part) => `${r.check}:not-run:${part.check}`)
            : [`${r.check}:${r.summary}`]
      )
    )
  ].sort();
  return {
    key: `${checks.join("|")}::${findingKeys.join("||")}`,
    checks,
    findingKeys
  };
}

/**
 * Fingerprint gate blockers that arrive as plain text instead of check results
 * (strict done-gate blockers, router fix messages).
 *
 * Same shape as the auto-verify fingerprint on purpose: every done-gate branch
 * feeds one `evaluateQaBlockerProgress`, so "did the blockers shrink" has a
 * single definition, so a repaired blocker is not punished like a stalled one.
 */
export function fingerprintBlockerTexts(
  check: string,
  texts: readonly string[]
): VerificationBlockerFingerprint {
  const findingKeys = [
    ...new Set(
      texts
        .map((text) => text.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((text) => `${check}:${text}`)
    )
  ].sort();
  const checks = findingKeys.length > 0 ? [check] : [];
  return {
    key: `${checks.join("|")}::${findingKeys.join("||")}`,
    checks,
    findingKeys
  };
}

export function evaluateQaBlockerProgress(
  previous: VerificationBlockerFingerprint | null | undefined,
  next: VerificationBlockerFingerprint
): QaBlockerProgress {
  if (!previous || !previous.key) return "first";
  if (previous.key === next.key) return "same";
  const checksDelta = next.checks.length - previous.checks.length;
  const findingsDelta = next.findingKeys.length - previous.findingKeys.length;
  // Growth in either dimension outweighs a shrink in the other: fixing one
  // check while five new findings appear must not refund the stalled budget.
  if (checksDelta > 0 || findingsDelta > 0) return "regressed";
  if (checksDelta < 0 || findingsDelta < 0) return "improved";
  // Same count, different blockers: the repair traded one failure for another.
  // That is not progress and must not refund the stalled-nudge budget.
  return next.findingKeys.every((key) => previous.findingKeys.includes(key)) ? "same" : "regressed";
}

/**
 * Failed checks, repair order first (types before lint before build …). The
 * order is a property of the checks, never of the user's wording.
 */
export function rankVerificationFailures(
  results: readonly AutoVerifyCheckResult[]
): AutoVerifyCheckResult[] {
  const failed = results.filter((r) => !r.skipped && !r.success);
  return [...failed].sort((a, b) => defaultCheckRank(a.check) - defaultCheckRank(b.check));
}

export function expandVerifyProjectFindings(result: AutoVerifyCheckResult): AutoVerifyCheckResult {
  if (result.check !== "workspace_verify_project" || result.findings.length > 0) {
    return result;
  }
  const listed = result.summary.match(/failed:\s*([^.]+)/i)?.[1];
  if (!listed) return result;
  const subchecks = listed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (subchecks.length === 0) return result;
  return {
    ...result,
    findings: subchecks.map((check) => ({
      severity: "error",
      message: `${check} failed`
    }))
  };
}

export function prepareVerificationResultsForControl(
  results: readonly AutoVerifyCheckResult[]
): AutoVerifyCheckResult[] {
  const expanded = results.map((r) =>
    r.check === "workspace_verify_project" ? expandVerifyProjectFindings(r) : r
  );
  return rankVerificationFailures(expanded);
}

export interface StructuredVerificationControl {
  mode: RecoveryModeState;
  /** Compact model-facing evidence lines (no repair-packet JSON). */
  evidenceLines: string[];
  repairPacket: RepairPacket | null;
  fingerprint: VerificationBlockerFingerprint;
  primaryCheck: string | undefined;
  targets: string[];
  /** Every failed result is only a check that did not run — the one verdict for the copy and the gate. */
  notChecked: boolean;
}

/**
 * Build the single done-gate verification control: RecoveryMode + compact
 * evidence. Repair packet stays structured data for tests/tooling — it is not
 * rendered as a second imperative block.
 */
export function buildStructuredVerificationControl(options: {
  report: Pick<HarnessAutoVerifyReport, "results" | "repairPacket" | "allPassed">;
  summary: string;
}): StructuredVerificationControl {
  const ranked = prepareVerificationResultsForControl(options.report.results);
  const fingerprint = fingerprintVerificationBlockers(options.report.results);
  const packet =
    options.report.repairPacket ??
    buildRepairPacket(
      ranked.map((r) => ({
        check: r.check,
        success: r.success,
        summary: r.summary,
        findings: r.findings
      }))
    );

  const primary = ranked[0];
  const targets = [
    ...new Set(
      (packet?.failures ?? [])
        .flatMap((f) => f.targets)
        .concat(
          ranked.flatMap((r) =>
            r.findings.map((f) => f.file).filter((file): file is string => Boolean(file))
          )
        )
    )
  ].slice(0, MAX_TARGETS);

  const observed = ranked
    .flatMap((r) =>
      r.findings.length > 0
        ? r.findings.map((f) => {
            const where = f.file ? ` (${f.file})` : "";
            return `${r.check}: ${f.message}${where}`;
          })
        : r.notChecked
          ? r.notChecked.map(
              (part) =>
                `${r.check}: not run — ${part.check}: ${part.reason || "no reason recorded"}`
            )
          : [`${r.check}: ${r.summary}`]
    )
    .slice(0, MAX_OBSERVED);

  const notChecked = ranked.length > 0 && ranked.every(isNotCheckedOnly);
  const primaryLabel = primary?.check ?? fingerprint.checks[0];
  const summaryParts = [
    options.summary,
    primaryLabel ? `Primary blocker: ${primaryLabel}.` : "",
    observed[0] ? `Observed: ${observed[0]}` : ""
  ].filter(Boolean);

  const mode = buildVerificationBlockedRecoveryMode(summaryParts.join(" "), {
    subjectPaths: targets,
    evidenceScope:
      dynamicEvidenceScope(fingerprint.checks.slice(0, 6)) ||
      RECOVERY_EVIDENCE_SCOPE.failingFinalChecks
  });

  return {
    mode,
    evidenceLines: observed,
    repairPacket: packet,
    fingerprint,
    primaryCheck: primaryLabel,
    targets,
    notChecked
  };
}

/** Single model-facing render: RecoveryMode + compact evidence bullets. */
export function renderVerificationEnablementControl(
  control: StructuredVerificationControl,
  servingClass?: ServingClass
): string {
  const evidence =
    control.evidenceLines.length > 0
      ? `\nEvidence:\n${control.evidenceLines.map((line) => `- ${line}`).join("\n")}`
      : "";
  return `${buildRecoveryModeMessageResolved(control.mode, servingClass)}${evidence}`;
}

/**
 * Decide whether a QA nudge is allowed given stalled-nudge limit, absolute
 * cap, and blocker fingerprint progress.
 */
export function resolveQaNudgeAllowance(options: {
  progress: QaBlockerProgress;
  stalledAttemptsAfterThis: number;
  absoluteAttemptsAfterThis: number;
  /** Nudges across every subject this submit — the cross-family backstop. */
  totalAttemptsAfterThis?: number;
  stalledLimit?: number;
  absoluteLimit?: number;
  totalLimit?: number;
}): { allowed: boolean; resetStalledBudget: boolean } {
  const stalledLimit = options.stalledLimit ?? RECOVERY_BUDGETS.qaGate.limit;
  const absoluteLimit = options.absoluteLimit ?? RECOVERY_BUDGETS.qaGate.absoluteLimit;
  const totalLimit = options.totalLimit ?? RECOVERY_BUDGETS.qaGate.totalLimit;
  const resetStalledBudget = options.progress === "improved";
  if (options.absoluteAttemptsAfterThis > absoluteLimit) {
    return { allowed: false, resetStalledBudget };
  }
  if (options.totalAttemptsAfterThis !== undefined && options.totalAttemptsAfterThis > totalLimit) {
    return { allowed: false, resetStalledBudget };
  }
  if (resetStalledBudget) {
    return { allowed: true, resetStalledBudget };
  }
  return {
    allowed: options.stalledAttemptsAfterThis <= stalledLimit,
    resetStalledBudget: false
  };
}
