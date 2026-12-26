// ── Change magnitude ────────────────────────────────────────────────────────
// How big a run's change is, the evidence tier that follows and which checks
// block done.
import {
  type LineFingerprint,
  changedLineCount,
  EMPTY_LINE_BASELINE,
  fingerprintLines
} from "./line-fingerprint.js";
import { normalizeQualityRelPath } from "../tools/workspace/workspace-quality-god-file.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { hasPackageManifestChanges } from "./qa-gate.js";
import type { EvidenceRequirementTier } from "../contracts/task-shape.js";
import type { HarnessAutoCheckName } from "./harness-check-plan.js";

/** Single-session change shape — one derivation for done-gate proportionality. */
export interface ChangeMagnitude {
  filesTouched: number;
  /** Lines touched across the files (per file the larger of removed and added; Infinity when unknown). */
  linesDelta: number;
  packageManifestChanged: boolean;
  greenfieldMode: boolean;
  slicePlanActive: boolean;
  qualityPassRequested: boolean;
}

export interface ChangeMagnitudeInput {
  changedFiles: readonly string[];
  /** Lines before the first write this session; a path without one counts as new. */
  baselineLinesByPath?: Readonly<Record<string, LineFingerprint>>;
  /** When omitted, `linesDelta` is unknown and trivial tier will not arm. */
  currentLinesByPath?: Readonly<Record<string, LineFingerprint>>;
  greenfieldMode?: boolean;
  slicePlanActive?: boolean;
  qualityPassRequested?: boolean;
}

/** Lines changed this session below which a single-file fix may finish without full verify. */
export const TRIVIAL_DONE_MAX_LINES = 20;

/** File count at or above which the full verification chain is always required. */
export const MAJOR_DONE_MIN_FILES = 12;

export function sumSessionLinesDelta(input: {
  changedFiles: readonly string[];
  baselineLinesByPath?: Readonly<Record<string, LineFingerprint>>;
  currentLinesByPath?: Readonly<Record<string, LineFingerprint>>;
}): number {
  if (!input.currentLinesByPath) return Number.POSITIVE_INFINITY;
  let delta = 0;
  for (const rel of input.changedFiles) {
    const key = normalizeQualityRelPath(rel);
    const current = input.currentLinesByPath[key];
    if (!current) continue;
    delta += changedLineCount(
      input.baselineLinesByPath?.[key] ?? EMPTY_LINE_BASELINE.fingerprint,
      current
    );
  }
  return delta;
}

export async function readCurrentLineFingerprints(
  workspaceRoot: string,
  changedFiles: readonly string[]
): Promise<Record<string, LineFingerprint>> {
  const out: Record<string, LineFingerprint> = {};
  for (const rel of changedFiles) {
    const key = normalizeQualityRelPath(rel);
    try {
      out[key] = fingerprintLines(await readFile(path.join(workspaceRoot, rel), "utf8"));
    } catch {
      out[key] = EMPTY_LINE_BASELINE.fingerprint;
    }
  }
  return out;
}

export function deriveChangeMagnitude(input: ChangeMagnitudeInput): ChangeMagnitude {
  const changedFiles = [...input.changedFiles];
  return {
    filesTouched: changedFiles.length,
    linesDelta: sumSessionLinesDelta(input),
    packageManifestChanged: hasPackageManifestChanges(changedFiles),
    greenfieldMode: input.greenfieldMode === true,
    slicePlanActive: input.slicePlanActive === true,
    qualityPassRequested: input.qualityPassRequested === true
  };
}

/**
 * Evidence tiers are model-independent and read only structural facts about the
 * change (file count, lines touched, a changed dependency set, plan state) —
 * never what a folder is called. Serving class only changes *who* runs checks.
 */
export function resolveEvidenceRequirementTier(
  magnitude: ChangeMagnitude
): EvidenceRequirementTier {
  if (magnitude.greenfieldMode) return "major";
  if (magnitude.slicePlanActive) return "major";
  if (magnitude.qualityPassRequested) return "major";
  if (magnitude.packageManifestChanged) return "major";
  if (magnitude.filesTouched >= MAJOR_DONE_MIN_FILES) return "major";

  if (magnitude.filesTouched === 1 && magnitude.linesDelta <= TRIVIAL_DONE_MAX_LINES) {
    return "trivial";
  }

  if (magnitude.filesTouched > 0) return "standard";
  return "none";
}

const MAJOR_ONLY_FINAL_CHECKS = new Set<HarnessAutoCheckName>([
  "workspace_verify_project",
  "workspace_perf_scan"
]);

/** Filter final-milestone auto-checks to match the evidence tier. */
export function filterHarnessChecksForEvidenceTier(
  checks: readonly HarnessAutoCheckName[],
  tier: EvidenceRequirementTier
): HarnessAutoCheckName[] {
  if (tier === "none" || tier === "trivial") return [];
  if (tier === "standard") {
    return checks.filter((check) => !MAJOR_ONLY_FINAL_CHECKS.has(check));
  }
  return [...checks];
}

/**
 * Checks whose failure holds Done: facts about the tree (missing files,
 * compile / syntax / runnable preflight, smoke, project verify,
 * supply-chain security, tests that regressed). Contract drift, consistency,
 * asset-wiring, quality and perf scans, the standalone-HTML policy and harness-authored
 * behavioral asserts are heuristics — they report and never retry a finished
 * turn.
 */
const DONE_BLOCKING_CHECKS: ReadonlySet<string> = new Set<HarnessAutoCheckName>([
  "workspace_integration_check",
  "stack_runnable_preflight",
  "workspace_web_smoke",
  "workspace_verify_project",
  "workspace_package_security_check",
  "regression_ledger"
]);

export function checkBlocksDone(check: string): boolean {
  return DONE_BLOCKING_CHECKS.has(check);
}

/** Final auto-verify at Done — skip for trivial (post-write diagnostics already ran). */
export function shouldRunFinalAutoVerifyForTier(tier: EvidenceRequirementTier): boolean {
  return tier === "standard" || tier === "major";
}
