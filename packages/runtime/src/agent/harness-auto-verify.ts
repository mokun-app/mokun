import { existsSync } from "node:fs";
import { asScalarString } from "../utils/unknown-record.js";
import path from "node:path";
import { isHarnessScratchPath } from "../workspace/harness-owned-paths.js";

import { workspaceAssetIntegrationCheck } from "../tools/workspace/workspace-asset-integration-check.js";
import { workspaceBrowserVerify } from "../tools/workspace/workspace-browser-verify.js";
import { workspacePackageSecurityCheck } from "../tools/workspace/workspace-package-security-check.js";
import { workspaceConsistencyCheck } from "../tools/workspace/workspace-consistency-check.js";
import { workspaceContractCheck } from "./contracts/index.js";
import { workspaceIntegrationCheck } from "../tools/workspace/workspace-integration-check.js";
import { workspaceWebSmoke } from "../tools/workspace/workspace-web-smoke.js";
import { workspaceProjectVerify } from "../tools/project-verifier.js";
import { workspaceQualityScan } from "../tools/workspace/workspace-quality-scan.js";
import { type QualitySessionDelta } from "../tools/workspace/workspace-quality-god-file.js";
import { workspacePerfScan } from "../tools/workspace/workspace-perf-scan.js";
import { workspaceRunnablePreflight } from "../tools/runnable-preflight.js";
import { hasPackageManifestChanges, latestEvidenceOutcome, type QaGateState } from "./qa-gate.js";
import { sniffVerificationContext } from "./verification-router.js";
import { sniffBehavioralVerifyRecipe } from "../tools/browser-verify/behavioral-verify-recipes.js";
import { runRegressionLedger } from "./regression-ledger.js";
import { checkStandaloneHtmlPolicy } from "./standalone-html-policy.js";
import {
  planHarnessAutoChecks,
  planHarnessAutoChecksFromEvidence,
  filterHarnessChecksForEvidenceTier,
  type AutoVerifyMilestone,
  type EvidenceRequirementTier,
  type HarnessAutoCheckName
} from "./harness-check-plan.js";
import { buildRepairPacket, type RepairPacket } from "./repair-packet.js";
import {
  preexistingFailureResult,
  recordVerificationEvidence
} from "./evidence/verification-evidence.js";
import { recordCountsAsPass, type EvidenceLedger } from "./evidence/evidence-ledger.js";
import { runWithUserCommandAbort } from "../sandbox/run-user-command.js";

import { buildCheckResult, servedSourceResult } from "./auto-verify-result.js";
import {
  finalTierFailureAttributor,
  verifyBaselineRunner,
  type AttributionHost,
  type BaselineMemo
} from "./turn/run/done-check-baseline.js";
import type { VerifyBaselineRunner } from "../tools/project-verify-baseline.js";
import { toError } from "../utils/unknown-error.js";

export type { AutoVerifyMilestone, HarnessAutoCheckName };

export interface AutoVerifyFinding {
  severity?: string;
  message: string;
  file?: string;
}

export interface AutoVerifyCheckResult {
  check: string;
  success: boolean;
  /** Soft-skip (infrastructure, or served source not loaded statically) — not a product failure; does not fail the report. */
  skipped?: boolean;
  summary: string;
  findings: AutoVerifyFinding[];
  /**
   * Nothing failed, yet the check is not satisfied: these parts of it did not
   * run, each with the reason the check recorded. Absent for a check that ran.
   */
  notChecked?: AutoVerifyNotChecked[];
}

export interface AutoVerifyNotChecked {
  check: string;
  reason: string;
}

export interface HarnessAutoVerifyReport {
  milestone: AutoVerifyMilestone;
  results: AutoVerifyCheckResult[];
  allPassed: boolean;
  message: string;
  repairPacket?: RepairPacket | null;
  /** The run was cancelled mid-verification: no results, no evidence recorded. */
  aborted?: boolean;
}

const ABORTED = Symbol("auto-verify-aborted");

/**
 * Checks do not take a signal themselves, so cancel races them: the caller
 * returns promptly and the check's result is discarded. The check's child
 * processes are stopped by the command-abort scope each check runs in
 * (`runWithUserCommandAbort`), so npm test/build do not run on after cancel.
 */
function raceAbort<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined
): Promise<T | typeof ABORTED> {
  if (!signal) return work;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(toError(error));
      }
    );
  });
}

function abortedReport(milestone: AutoVerifyMilestone): HarnessAutoVerifyReport {
  return {
    milestone,
    results: [],
    allPassed: false,
    aborted: true,
    message: `[AUTO VERIFY — ${milestone}] Cancelled before verification finished.`
  };
}

async function behavioralVerifyCheck(
  workspaceRoot: string,
  staticFiles: string[]
): Promise<string> {
  const recipe = await sniffBehavioralVerifyRecipe({
    workspaceRoot,
    changedFiles: staticFiles
  });
  if (!recipe) {
    return JSON.stringify({
      success: false,
      summary: "No HTML entry for behavioral verify recipe."
    });
  }
  return workspaceBrowserVerify({
    workspaceRoot,
    ...(recipe.htmlPath ? { htmlPath: recipe.htmlPath } : {}),
    noConsoleErrors: true,
    evaluate: recipe.evaluate,
    clicks: recipe.clicks,
    ...(recipe.postClickEvaluate ? { postClickEvaluate: recipe.postClickEvaluate } : {}),
    ...(recipe.waitAfterLoadMs !== undefined ? { waitAfterLoadMs: recipe.waitAfterLoadMs } : {}),
    // Console + recipe asserts only — no auto vision inject on harness verify.
    autoBehavioralRecipe: false
  });
}

async function regressionLedgerCheck(workspaceRoot: string): Promise<string> {
  const report = await runRegressionLedger(workspaceRoot);
  if (report.entries.length === 0) {
    return JSON.stringify({ success: true, summary: "No regression ledger entries." });
  }
  return JSON.stringify({
    success: report.allPassed,
    summary: report.allPassed
      ? `All ${report.results.length} regression check(s) passed.`
      : `Regression ledger: ${report.results.filter((r) => !r.success).length} failure(s).`,
    findings: report.results
      .filter((r) => !r.success)
      .map((r) => ({ severity: "error", message: `${r.label}: ${r.summary}` }))
  });
}

async function executeCheck(
  check: HarnessAutoCheckName,
  workspaceRoot: string,
  changedFiles: string[],
  sniff: Awaited<ReturnType<typeof sniffVerificationContext>>,
  sessionDelta?: QualitySessionDelta,
  baseline?: VerifyBaselineRunner
): Promise<string> {
  const pathArgs = { paths: changedFiles, max_files: 80 };
  const staticFiles = changedFiles.filter((file) => !sniff.servedSources.includes(file));
  switch (check) {
    case "workspace_consistency_check":
      return workspaceConsistencyCheck(workspaceRoot, pathArgs);
    case "workspace_contract_check":
      return workspaceContractCheck(workspaceRoot, pathArgs);
    case "workspace_integration_check":
      return workspaceIntegrationCheck(workspaceRoot, pathArgs);
    case "workspace_asset_integration_check":
      return workspaceAssetIntegrationCheck(workspaceRoot, pathArgs);
    case "workspace_standalone_html_policy":
      return checkStandaloneHtmlPolicy({ workspaceRoot, changedFiles });
    case "workspace_web_smoke":
      return workspaceWebSmoke({
        workspaceRoot,
        paths: staticFiles,
        // Absolute changed files sit in a write grant (project library, working
        // folder) — this session wrote them through the write sandbox, so their
        // folders may serve the page.
        grantRoots: staticFiles
          .filter((file) => path.isAbsolute(file))
          .map((file) => path.dirname(file))
      });
    case "behavioral_verify":
      return behavioralVerifyCheck(workspaceRoot, staticFiles);
    case "workspace_package_security_check":
      return workspacePackageSecurityCheck(workspaceRoot);
    case "stack_runnable_preflight":
      return workspaceRunnablePreflight(workspaceRoot, false);
    case "workspace_quality_scan":
      return workspaceQualityScan({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {}),
        ...(sessionDelta ? { sessionDelta } : {})
      });
    case "workspace_perf_scan":
      return workspacePerfScan({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {})
      });
    case "workspace_verify_project":
      return workspaceProjectVerify({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {}),
        includeTests: true,
        includeAudit: hasPackageManifestChanges(changedFiles),
        includeQualityScan: false,
        ...(sessionDelta ? { sessionDelta } : {}),
        ...(baseline ? { baseline } : {})
      });
    case "regression_ledger":
      return regressionLedgerCheck(workspaceRoot);
    default:
      return JSON.stringify({
        success: false,
        summary: `Unknown auto-verify check: ${asScalarString(check)}`
      });
  }
}

async function attributeFinalFailure(
  check: HarnessAutoCheckName,
  raw: string,
  options: Parameters<typeof runHarnessAutoVerification>[0],
  sniff: Awaited<ReturnType<typeof sniffVerificationContext>>
): Promise<string> {
  const attribute =
    options.attributeFailure ??
    (options.attributionHost
      ? finalTierFailureAttributor(
          options.attributionHost,
          options.changedFiles,
          options.baselineMemo
        )
      : undefined);
  if (!attribute) return raw;
  // `workspace_verify_project` attributes inside itself, per check.
  if (check !== "stack_runnable_preflight" || buildCheckResult(check, raw).success) return raw;
  const own = await attribute(check, raw, (root) =>
    executeCheck(check, root, options.changedFiles, sniff, options.sessionDelta)
  );
  if (own.length > 0) return raw;
  return preexistingFailureResult(
    `${check}: only failures that existed before this run (reported, not blocking).`
  );
}

/**
 * Channel-owned resolution for a control that lists failed auto-verify checks:
 * resolved once every failing (check, subject) pair has newer passing evidence
 * in the ledger — from any producer (post-write auto-verify, a
 * `workspace_verify_project` call, the next final verify). Keyed per subject
 * like the done gate's evidence identity: a pass scoped to one file must not
 * retire a failure that still stands on another. The failing subjects are the
 * latest failing record's subject for that check; a subject-less record falls
 * back to the check's latest outcome. Pure read; evaluated each turn.
 */
export function autoVerifyFailuresResolvedPredicate(
  ledger: EvidenceLedger | undefined,
  failed: ReadonlyArray<Pick<AutoVerifyCheckResult, "check">>
): () => boolean {
  const checks = [...new Set(failed.map((result) => result.check))];
  const failingSubjects = new Map(
    checks.map((check) => [check, latestFailingSubjects(ledger, check)] as const)
  );
  return () =>
    checks.length > 0 &&
    checks.every((check) => {
      const subjects = failingSubjects.get(check) ?? [];
      if (subjects.length === 0) {
        const latest = latestEvidenceOutcome(ledger, check);
        return latest !== null && recordCountsAsPass(latest);
      }
      return subjects.every((subject) => latestPassesForSubject(ledger, check, subject));
    });
}

function latestFailingSubjects(ledger: EvidenceLedger | undefined, check: string): string[] {
  let latest: { subject: string[]; at: number } | null = null;
  for (const record of ledger?.all() ?? []) {
    if (record.checkId !== check || recordCountsAsPass(record) || record.outcome === "skip")
      continue;
    if (!latest || record.at >= latest.at) latest = { subject: record.subject, at: record.at };
  }
  return latest ? [...latest.subject] : [];
}

/** Latest outcome among records of `check` whose subject covers `subject`. */
function latestPassesForSubject(
  ledger: EvidenceLedger | undefined,
  check: string,
  subject: string
): boolean {
  let latest: { passing: boolean; at: number } | null = null;
  for (const record of ledger?.all() ?? []) {
    if (record.checkId !== check || !record.subject.includes(subject)) continue;
    if (!latest || record.at >= latest.at) {
      latest = { passing: recordCountsAsPass(record), at: record.at };
    }
  }
  return latest?.passing === true;
}

export function formatAutoVerifyReport(report: HarnessAutoVerifyReport): string {
  const lines = [
    `[AUTO VERIFY — ${report.milestone}] Mokun ran verification in-process (no tool call needed).`,
    ""
  ];

  for (const result of report.results) {
    const status = result.skipped
      ? result.notChecked
        ? "NOT CHECKED"
        : "SKIP"
      : result.success
        ? "PASS"
        : "FAIL";
    lines.push(`${result.check}: ${status} — ${result.summary}`);
    for (const finding of result.findings) {
      const where = finding.file ? ` (${finding.file})` : "";
      lines.push(`  - ${finding.message}${where}`);
    }
    if (result.skipped) {
      for (const part of result.notChecked ?? []) lines.push(`  - ${part.check}: ${part.reason}`);
    }
  }

  lines.push("");
  if (report.allPassed) {
    const skipped = report.results.filter((r) => r.skipped && !r.notChecked);
    if (skipped.length > 0) {
      lines.push(
        "Product checks passed. Browser verify was unavailable because of Mokun infrastructure; no project dependency is implicated."
      );
    } else if (report.results.some((r) => r.notChecked)) {
      lines.push("No check failed; what is marked NOT CHECKED stays unverified.");
    } else {
      lines.push(
        "All automated checks passed; harness verification is complete for this milestone."
      );
    }
  } else {
    // Repair packet stays on report.repairPacket for the structured
    // verification-enablement plane — do not append a second imperative JSON
    // command layer for the model here.
    const failed = report.results.filter((r) => !r.skipped && !r.success);
    if (failed[0]) {
      lines.push(`Primary failure: ${failed[0].check}. The cited evidence remains unresolved.`);
    }
  }

  return lines.join("\n");
}

/**
 * The run's written paths that are still on disk. A file the run deleted
 * afterwards (shell `rm`, `workspace_delete`) is not a verification subject —
 * checking it would report "file not found" on a correct run. Callers derive
 * their `changedFiles` through this, so the write ledger itself keeps the
 * delete as a change (Files Changed, bridge seed) while no check is aimed at it.
 * Scratch under `.mokun/tmp/` is no project source, so no check is aimed at it either.
 */
export function presentChangedFiles(
  workspaceRoot: string,
  changedFiles: readonly string[]
): string[] {
  return changedFiles.filter(
    (file) => !isHarnessScratchPath(file) && existsSync(path.resolve(workspaceRoot, file))
  );
}

type AutoVerifyOptions = Parameters<typeof runHarnessAutoVerification>[0];

/** The checks this milestone runs: evidence-aware when a ledger exists, narrowed to the final evidence tier. */
async function planAutoChecks(
  options: AutoVerifyOptions,
  sniff: Awaited<ReturnType<typeof sniffVerificationContext>>
): Promise<HarnessAutoCheckName[]> {
  const { changedFiles } = options;
  // Only fresh passing evidence removes an applicable check. Without a
  // ledger the plan is applicability-only, so checks re-run — re-verifying is
  // the honest degradation, never "ran counts as passed".
  const checkIntent = {
    ...(options.actClass ? { actClass: options.actClass } : {}),
    ...(options.qualityPassRequested ? { qualityPassRequested: options.qualityPassRequested } : {}),
    ...(options.sliceRequiresBrowser ? { sliceRequiresBrowser: options.sliceRequiresBrowser } : {})
  };
  const plannedRaw = options.evidenceLedger
    ? await planHarnessAutoChecksFromEvidence({
        milestone: options.milestone,
        sniff,
        registryToolNames: options.registryToolNames,
        changedFiles,
        workspaceRoot: options.workspaceRoot,
        ledger: options.evidenceLedger,
        ...checkIntent,
        ...(options.explicitChecks ? { explicitChecks: options.explicitChecks } : {})
      })
    : planHarnessAutoChecks({
        milestone: options.milestone,
        sniff,
        state: options.state,
        registryToolNames: options.registryToolNames,
        changedFiles,
        workspaceRoot: options.workspaceRoot,
        ...checkIntent,
        ...(options.explicitChecks ? { explicitChecks: options.explicitChecks } : {})
      });

  return options.milestone === "final" && options.evidenceTier
    ? filterHarnessChecksForEvidenceTier(plannedRaw, options.evidenceTier)
    : plannedRaw;
}

/** Run verification checks in-process and return a compact report for local LLMs. */
export async function runHarnessAutoVerification(options: {
  workspaceRoot: string;
  changedFiles: string[];
  state: QaGateState;
  milestone: AutoVerifyMilestone;
  registryToolNames: string[];
  explicitChecks?: HarnessAutoCheckName[];
  evidenceLedger?: EvidenceLedger;
  agentId?: string;
  parentId?: string;
  sessionDelta?: QualitySessionDelta;
  /** Only applies at milestone `final`. Mid-session milestones unchanged. */
  evidenceTier?: EvidenceRequirementTier;
  actClass?: import("./task-harness/task-harness-types.js").UserActClass;
  qualityPassRequested?: boolean;
  sliceRequiresBrowser?: boolean;
  /** User cancel: stop between and during checks instead of finishing them. */
  abortSignal?: AbortSignal;
  /**
   * Every milestone: which failure lines of a whole-project check this run
   * caused (pre-run baseline, `done-check-baseline.ts`). Empty → the check
   * counts as satisfied — the project already failed it before this run.
   */
  attributeFailure?: (
    check: HarnessAutoCheckName,
    raw: string,
    rerun: (root: string) => Promise<string>,
    scope?: string
  ) => Promise<string[]>;
  /** URLs of this chat's running dev servers; named when a served source is not checked. */
  devServerUrls?: readonly string[];
  /** Builds {@link attributeFailure} from the orchestrator (pre-run tree + user signal). */
  attributionHost?: AttributionHost;
  /** The run's baseline outcomes: later milestones and the final tier reuse them. */
  baselineMemo?: BaselineMemo;
}): Promise<HarnessAutoVerifyReport> {
  if (options.abortSignal?.aborted) return abortedReport(options.milestone);
  const { changedFiles } = options;
  const sniff = await sniffVerificationContext({
    workspaceRoot: options.workspaceRoot,
    changedFiles,
    registryToolNames: options.registryToolNames,
    state: options.state
  });

  const planned = await planAutoChecks(options, sniff);

  if (options.abortSignal?.aborted) return abortedReport(options.milestone);
  const servedNote = servedSourceResult(sniff.servedSources, options.devServerUrls ?? []);
  if (planned.length === 0) {
    if (servedNote) return reportOf(options.milestone, [servedNote]);
    return {
      milestone: options.milestone,
      results: [],
      allPassed: true,
      message: `[AUTO VERIFY — ${options.milestone}] No applicable checks pending.`
    };
  }

  const results: AutoVerifyCheckResult[] = [];
  const qaResults: Array<{ name: string; content: string }> = [];
  for (const check of planned) {
    const raw = await raceAbort(
      runWithUserCommandAbort(options.abortSignal, () =>
        executeCheck(
          check,
          options.workspaceRoot,
          changedFiles,
          sniff,
          options.sessionDelta,
          options.attributionHost && options.baselineMemo
            ? verifyBaselineRunner(options.attributionHost, options.baselineMemo)
            : undefined
        )
      ),
      options.abortSignal
    );
    if (raw === ABORTED) return abortedReport(options.milestone);
    const content = await attributeFinalFailure(check, raw, options, sniff);
    results.push(buildCheckResult(check, content));
    qaResults.push({ name: check, content });
  }

  if (options.evidenceLedger) {
    await recordVerificationEvidence({
      ledger: options.evidenceLedger,
      workspaceRoot: options.workspaceRoot,
      subjects: changedFiles,
      results: qaResults,
      ...(options.agentId ? { agentId: options.agentId } : {}),
      ...(options.parentId ? { parentId: options.parentId } : {})
    });
  }

  return reportOf(options.milestone, servedNote ? [...results, servedNote] : results);
}

function reportOf(
  milestone: AutoVerifyMilestone,
  results: AutoVerifyCheckResult[]
): HarnessAutoVerifyReport {
  const report: HarnessAutoVerifyReport = {
    milestone,
    results,
    allPassed: results.every((result) => result.success),
    message: "",
    repairPacket: buildRepairPacket(results.filter((r) => !r.skipped))
  };
  report.message = formatAutoVerifyReport(report);
  return report;
}
