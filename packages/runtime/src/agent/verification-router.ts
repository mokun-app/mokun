import { readFile } from "node:fs/promises";
import {
  looksLikePresentationWebChangedFiles,
  sniffInteractiveWebWork,
  sniffVanillaWebWork
} from "./interactive-web-guidance.js";
import {
  planHarnessAutoChecks,
  planHarnessAutoChecksFromEvidence,
  filterHarnessChecksForEvidenceTier,
  type EvidenceRequirementTier,
  type HarnessAutoCheckName
} from "./harness-check-plan.js";
import {
  isBrowserQaToolName,
  QA_CODE_FILE_RE,
  QA_WEB_CONFIG_RE,
  QA_WEB_FILE_RE,
  type QaGateState
} from "./qa-gate.js";
import type { UserActClass } from "./task-harness-types.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { detectHtmlEntry, isServedSource } from "../tools/workspace-static-serve.js";
import type { SlicePlanState } from "./slice-orchestrator.js";

export function sliceRequiresBrowserVerification(
  slicePlanState: SlicePlanState | null | undefined
): boolean {
  const slice = slicePlanState?.slices[slicePlanState.activeIndex];
  return slice?.requiredHarnessChecks?.some((check) => /browser|behavioral/i.test(check)) ?? false;
}

export const MID_TASK_VERIFICATION_MILESTONES = [2, 5] as const;

export interface VerificationContext {
  workspaceRoot: string;
  changedFiles: string[];
  registryToolNames: string[];
  state: QaGateState;
  readFileUtf8?: (absPath: string) => Promise<string>;
  evidenceLedger?: EvidenceLedger;
  /** Filter final auto-check demand by change magnitude. */
  evidenceTier?: EvidenceRequirementTier;
  actClass?: UserActClass;
  qualityPassRequested?: boolean;
  sliceRequiresBrowser?: boolean;
}

export interface VerificationSniff {
  changedCodeFiles: string[];
  changedWebFiles: string[];
  /** Changed HTML the project's own server renders: never a static page, so no browser check takes it (`isServedSource`). */
  servedSources: string[];
  needsInteractivePerfScan: boolean;
  needsVanillaWebChecks: boolean;
  /** HTML/CSS presentation surface changed — needs smoke even without scripts. */
  needsPresentationWebChecks: boolean;
  hasBrowserQaTool: boolean;
}

/**
 * True when the browser verifiers can open a page for this change: a changed
 * HTML file, or an HTML entry `workspace_browser_verify` / `workspace_web_smoke`
 * would discover (`detectHtmlEntry`). Changed `.js` / `.ts` / `.json` alone is
 * not a page — a Node script or library has no surface to click, so a browser
 * requirement there is unsatisfiable and only burns the Done budget. Every
 * browser-shaped check (vanilla-web checks, behavioral Done evidence) is gated
 * on this one predicate.
 */
export async function hasBrowserSurface(
  workspaceRoot: string,
  changedWebFiles: readonly string[]
): Promise<boolean> {
  if (changedWebFiles.length === 0) return false;
  if (changedWebFiles.some((filePath) => /\.html?$/i.test(filePath))) return true;
  return (await detectHtmlEntry(workspaceRoot)) !== null;
}

export async function sniffVerificationContext(
  options: VerificationContext
): Promise<VerificationSniff> {
  const readFileUtf8 = options.readFileUtf8 ?? ((absPath) => readFile(absPath, "utf8"));
  const changedCodeFiles = options.changedFiles.filter((filePath) =>
    QA_CODE_FILE_RE.test(filePath)
  );
  const changedWebFiles = options.changedFiles.filter(
    (filePath) => QA_WEB_FILE_RE.test(filePath) || QA_WEB_CONFIG_RE.test(filePath)
  );
  const servedSources = changedWebFiles.filter((filePath) =>
    isServedSource(options.workspaceRoot, filePath)
  );
  const staticWebFiles = changedWebFiles.filter((filePath) => !servedSources.includes(filePath));
  const sniffPaths = changedWebFiles.length > 0 ? changedWebFiles : changedCodeFiles;
  const staticSniffPaths = sniffPaths.filter((filePath) => !servedSources.includes(filePath));

  const [needsInteractivePerfScan, vanillaWebWork, browserSurface] = await Promise.all([
    sniffInteractiveWebWork(options.workspaceRoot, sniffPaths, readFileUtf8),
    sniffVanillaWebWork(options.workspaceRoot, staticSniffPaths, readFileUtf8),
    hasBrowserSurface(options.workspaceRoot, staticWebFiles)
  ]);
  const needsVanillaWebChecks = vanillaWebWork && browserSurface;

  return {
    changedCodeFiles,
    changedWebFiles,
    servedSources,
    needsInteractivePerfScan,
    needsVanillaWebChecks,
    needsPresentationWebChecks:
      looksLikePresentationWebChangedFiles(
        options.changedFiles.filter((filePath) => !servedSources.includes(filePath))
      ) && browserSurface,
    hasBrowserQaTool: options.registryToolNames.some((name) => isBrowserQaToolName(name))
  };
}

export interface OutstandingVerificationPlan {
  autoChecks: HarnessAutoCheckName[];
}

/** Checks the harness can run itself before Done (the final tier runs them). */
export async function buildOutstandingVerificationPlan(
  options: VerificationContext
): Promise<OutstandingVerificationPlan> {
  const { state } = options;
  if (options.evidenceTier === "trivial") {
    return { autoChecks: [] };
  }
  const sniff = await sniffVerificationContext(options);
  const ledger = options.evidenceLedger;

  const checkIntent = {
    ...(options.actClass ? { actClass: options.actClass } : {}),
    ...(options.qualityPassRequested ? { qualityPassRequested: options.qualityPassRequested } : {}),
    ...(options.sliceRequiresBrowser ? { sliceRequiresBrowser: options.sliceRequiresBrowser } : {})
  };
  const autoChecksRaw = ledger
    ? await planHarnessAutoChecksFromEvidence({
        milestone: "final",
        sniff,
        registryToolNames: options.registryToolNames,
        changedFiles: options.changedFiles,
        workspaceRoot: options.workspaceRoot,
        ledger,
        ...checkIntent
      })
    : planHarnessAutoChecks({
        milestone: "final",
        sniff,
        state,
        registryToolNames: options.registryToolNames,
        changedFiles: options.changedFiles,
        workspaceRoot: options.workspaceRoot,
        ...checkIntent
      });
  const autoChecks = filterHarnessChecksForEvidenceTier(
    autoChecksRaw,
    options.evidenceTier ?? "major"
  );

  return { autoChecks };
}

export function nextMidTaskMilestone(
  fileCount: number,
  issued: ReadonlySet<number>
): number | null {
  for (const milestone of MID_TASK_VERIFICATION_MILESTONES) {
    if (fileCount >= milestone && !issued.has(milestone)) return milestone;
  }
  return null;
}
