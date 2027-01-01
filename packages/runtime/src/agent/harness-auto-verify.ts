import { existsSync } from "node:fs";
import path from "node:path";
import { isHarnessScratchPath } from "../workspace/harness-owned-paths.js";

import type { QualitySessionDelta } from "../tools/workspace/workspace-quality-god-file.js";
import type { QaGateState } from "./qa-gate.js";
import { sniffVerificationContext } from "./verification-router.js";
import {
  planHarnessAutoChecks,
  planHarnessAutoChecksFromEvidence,
  type AutoVerifyMilestone,
  type EvidenceRequirementTier,
  type HarnessAutoCheckName
} from "./harness-check-plan.js";
import { filterHarnessChecksForEvidenceTier } from "./change-magnitude.js";
import type { RepairPacket } from "./repair-packet.js";
import { recordVerificationEvidence } from "./evidence/verification-evidence.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { runWithUserCommandAbort } from "../sandbox/run-user-command.js";

import { buildCheckResult, servedSourceResult } from "./auto-verify-result.js";
import {
  verifyBaselineRunner,
  type AttributionHost,
  type BaselineMemo
} from "./turn/run/done-check-baseline.js";
import { withShownCheckProgress, type HarnessCheckSink } from "./harness-check-progress.js";
import { toError } from "../utils/unknown-error.js";
import { executeCheck, attributeFinalFailure } from "./harness-auto-check-run.js";
import { reportOf } from "./harness-auto-verify-report.js";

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

/** The checks this milestone runs: evidence-aware when a ledger exists, narrowed to the final evidence tier. */
async function planAutoChecks(
  options: HarnessAutoVerifyOptions,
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

export interface HarnessAutoVerifyOptions {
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
   * Test seam: replaces the attribution built from `attributionHost`.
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
  /** Hears what the checks do once they take time. */
  onProgress?: HarnessCheckSink;
}

/** Run verification checks in-process and return a compact report for local LLMs. */
export function runHarnessAutoVerification(
  options: HarnessAutoVerifyOptions
): Promise<HarnessAutoVerifyReport> {
  return withShownCheckProgress(options.onProgress, () => runPlannedChecks(options));
}

async function runPlannedChecks(
  options: HarnessAutoVerifyOptions
): Promise<HarnessAutoVerifyReport> {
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
