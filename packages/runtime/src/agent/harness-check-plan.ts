import { shouldRunProjectVerify, shouldRunQualityScan } from "./code-quality-guidance.js";
import { createQaGateState, hasPackageManifestChanges, type QaGateState } from "./qa-gate.js";
import type { VerificationSniff } from "./verification-router.js";
import type { UserActClass } from "./task-harness-types.js";

/**
 * Evidence-owned gate — disk HTML alone must not mandate browser done
 * evidence, and neither does the user's wording: a defect report, a quality
 * pass, a slice that declares a browser check or visual-evidence recovery.
 */
export function requiresBrowserVerificationForDone(input: {
  actClass?: UserActClass;
  qualityPassRequested?: boolean;
  sliceRequiresBrowser?: boolean;
}): boolean {
  if (input.actClass === "bug_report") return true;
  if (input.qualityPassRequested) return true;
  return input.sliceRequiresBrowser === true;
}

export interface HarnessCheckIntentContext {
  actClass?: UserActClass;
  qualityPassRequested?: boolean;
  sliceRequiresBrowser?: boolean;
  /** The check was declared (authored requirement / explicit list), not planned. */
  explicitDeclaration?: boolean;
}
import { detectWorkspaceManifest } from "../tools/runnable-preflight.js";
import { hasFreshVerificationSatisfied } from "./evidence/verification-evidence.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeQualityRelPath } from "../tools/workspace-quality-scan.js";
import {
  changedLineCount,
  EMPTY_LINE_BASELINE,
  fingerprintLines,
  type LineFingerprint
} from "./line-fingerprint.js";

export type AutoVerifyMilestone = "post_write" | 2 | 5 | "final";

export type HarnessAutoCheckName =
  | "workspace_consistency_check"
  | "workspace_contract_check"
  | "workspace_integration_check"
  | "workspace_asset_integration_check"
  | "workspace_standalone_html_policy"
  | "stack_runnable_preflight"
  | "workspace_web_smoke"
  | "behavioral_verify"
  | "workspace_package_security_check"
  | "workspace_verify_project"
  | "workspace_quality_scan"
  | "workspace_perf_scan"
  | "regression_ledger";

const ALL_CHECKS: HarnessAutoCheckName[] = [
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_standalone_html_policy",
  "workspace_package_security_check",
  "stack_runnable_preflight",
  "workspace_web_smoke",
  "behavioral_verify",
  "workspace_quality_scan",
  "workspace_verify_project",
  "workspace_perf_scan",
  "regression_ledger"
];

const STATIC_CHECKS = new Set<HarnessAutoCheckName>([
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_standalone_html_policy",
  "workspace_package_security_check"
]);

const MID_CHECKS = new Set<HarnessAutoCheckName>([
  "workspace_web_smoke",
  "behavioral_verify",
  "workspace_quality_scan",
  "workspace_verify_project"
]);

const FINAL_ONLY_CHECKS = new Set<HarnessAutoCheckName>([
  "workspace_perf_scan",
  "regression_ledger"
]);

function milestoneAllows(check: HarnessAutoCheckName, milestone: AutoVerifyMilestone): boolean {
  if (check === "stack_runnable_preflight") {
    // Whole-project compile/type check at milestones and Done only: mid
    // multi-file refactor the project is red by construction, and the written
    // file's own diagnostics (syntax, language server) run after every batch.
    return milestone === 2 || milestone === "final";
  }
  // Vanilla web smoke must run early enough to unlock the next slice after site/runnable core.
  if (check === "workspace_web_smoke") {
    return (
      milestone === "post_write" || milestone === 2 || milestone === 5 || milestone === "final"
    );
  }
  if (STATIC_CHECKS.has(check)) return true;
  if (MID_CHECKS.has(check)) return milestone === 5 || milestone === "final";
  if (FINAL_ONLY_CHECKS.has(check)) return milestone === "final";
  return false;
}

const KNOWN_AUTO_CHECKS = new Set<string>(ALL_CHECKS);

/**
 * The checks the final gate can block on as soon as ordinary code writes exist,
 * with no further change-shape condition (no web files, no manifest change, no
 * browser verifier). This is the set the TOOL SURFACE must arm the moment writes
 * appear — see `verifyPins` in `code-surface-policy.ts`.
 *
 * Failure class this closes: the surface armed one hand-picked verifier while
 * the gate blocked on a different one, so a normal two-file edit ended with the
 * gate demanding `workspace_contract_check` evidence from a tool that was never
 * on the wire. The only route back was a mid-loop tool-surface refresh — and
 * mutating the tool block eight turns deep cost a full re-prefill
 * of the whole conversation (measured: 565 s, versus a 19 s median turn).
 *
 * Deliberately change-shape-INDEPENDENT: pinning from the live sniff would make
 * the tool block a function of the working tree, which is precisely the prefix
 * churn this is meant to avoid. `harness-check-plan.test.ts` asserts this stays
 * equal to the final milestone's demand for a plain code change intersected with
 * the pinnable verifier surface, so a newly added write-gated check cannot
 * silently drift out of the tool block. Harness-internal checks with no callable
 * tool (`regression_ledger`) fall out of that intersection by construction.
 */
export const WRITE_GATED_AUTO_CHECKS: readonly HarnessAutoCheckName[] = [
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_quality_scan",
  "workspace_verify_project"
];

/**
 * The model-facing tool(s) that must be on the code wire once writes exist:
 * the verify frontdoor that produces evidence for every
 * {@link WRITE_GATED_AUTO_CHECKS} id (its `checks` selection covers the static
 * scans). The ids above are INTERNAL auto-check names — several are legacy
 * frontdoors deliberately excluded from the code wire — so a surface invariant
 * must probe this list, never the check-id list (probing the ids made every
 * writing code submit spend a refresh slot on a false "missing verifier").
 */
export const WRITE_GATED_VERIFIER_WIRE_TOOLS = ["workspace_verify_project"] as const;

/**
 * Pure applicability — whether this check makes sense for the change shape.
 * Satisfaction is NOT decided here: only fresh passing evidence removes an
 * applicable check (via {@link planHarnessAutoChecksFromEvidence}).
 *
 * Workplan/done-gate evidence uses the same plane: a requirement that can
 * never be produced for this change shape must not block completion.
 */
export function isHarnessCheckApplicable(
  check: string,
  sniff: VerificationSniff,
  changedFiles: string[],
  registryToolNames: string[],
  workspaceRoot: string,
  intent?: HarnessCheckIntentContext
): boolean {
  if (!KNOWN_AUTO_CHECKS.has(check)) {
    // Unknown check ids stay demanded (fail closed).
    return true;
  }
  // Requirements reaching this helper were authored (slice / workplan checkRefs).
  return isCheckApplicable(
    check as HarnessAutoCheckName,
    sniff,
    createQaGateState(),
    changedFiles,
    registryToolNames,
    workspaceRoot,
    { ...intent, explicitDeclaration: true }
  );
}

function isCheckApplicable(
  check: HarnessAutoCheckName,
  sniff: VerificationSniff,
  _state: QaGateState,
  changedFiles: string[],
  registryToolNames: string[],
  workspaceRoot: string,
  intent?: HarnessCheckIntentContext
): boolean {
  const hasBrowserVerify = registryToolNames.includes("workspace_browser_verify");
  const packageManifestChanged = hasPackageManifestChanges(changedFiles);

  switch (check) {
    case "workspace_consistency_check":
      return sniff.changedCodeFiles.length >= 2;
    case "workspace_contract_check":
      return sniff.changedCodeFiles.length >= 2;
    case "workspace_integration_check":
      return sniff.needsVanillaWebChecks;
    case "workspace_asset_integration_check":
      return sniff.needsVanillaWebChecks;
    case "workspace_standalone_html_policy":
      // Declared checks only (slice acceptance / explicit list) — never planned
      // from the user's wording; see the explicit branch below.
      return (
        intent?.explicitDeclaration === true &&
        sniff.changedWebFiles.some((filePath) => /\.html?$/i.test(filePath))
      );
    case "workspace_package_security_check":
      return packageManifestChanged;
    case "stack_runnable_preflight":
      return detectWorkspaceManifest(workspaceRoot) !== null && sniff.changedCodeFiles.length >= 1;
    case "workspace_web_smoke":
      return (
        (sniff.needsVanillaWebChecks || sniff.needsPresentationWebChecks) &&
        sniff.changedWebFiles.length > sniff.servedSources.length
      );
    case "behavioral_verify":
      return (
        requiresBrowserVerificationForDone({
          ...(intent?.actClass ? { actClass: intent.actClass } : {}),
          ...(intent?.qualityPassRequested
            ? { qualityPassRequested: intent.qualityPassRequested }
            : {}),
          ...(intent?.sliceRequiresBrowser
            ? { sliceRequiresBrowser: intent.sliceRequiresBrowser }
            : {})
        }) &&
        sniff.needsVanillaWebChecks &&
        hasBrowserVerify
      );
    case "workspace_quality_scan":
      return shouldRunQualityScan(sniff.changedCodeFiles.length);
    case "workspace_verify_project":
      return shouldRunProjectVerify(
        sniff.changedCodeFiles.length,
        sniff.changedWebFiles.length,
        packageManifestChanged
      );
    case "workspace_perf_scan":
      return sniff.needsInteractivePerfScan;
    case "regression_ledger":
      return changedFiles.length > 0;
    default:
      return false;
  }
}

function htmlChangedForBrowserEyes(sniff: VerificationSniff, changedFiles: string[]): boolean {
  return [...sniff.changedWebFiles, ...changedFiles].some(
    (filePath) => /\.html?$/i.test(filePath) && !sniff.servedSources.includes(filePath)
  );
}

/**
 * Auto-run browser verify after HTML writes as eyes — not a Done-gate.
 * Workplan/done still use isHarnessCheckApplicable → requiresBrowserVerificationForDone.
 */
function withBehavioralVerifyAutoEyes(
  planned: HarnessAutoCheckName[],
  options: {
    milestone: AutoVerifyMilestone;
    sniff: VerificationSniff;
    registryToolNames: string[];
    changedFiles: string[];
  }
): HarnessAutoCheckName[] {
  if (planned.includes("behavioral_verify")) return planned;
  if (
    options.milestone !== "post_write" &&
    options.milestone !== 5 &&
    options.milestone !== "final"
  ) {
    return planned;
  }
  if (!options.sniff.needsVanillaWebChecks) return planned;
  if (!htmlChangedForBrowserEyes(options.sniff, options.changedFiles)) return planned;
  if (!options.registryToolNames.includes("workspace_browser_verify")) return planned;
  return [...planned, "behavioral_verify"];
}

/** Plan which harness checks to auto-run for a milestone depth. */
export function planHarnessAutoChecks(
  options: {
    milestone: AutoVerifyMilestone;
    sniff: VerificationSniff;
    state: QaGateState;
    registryToolNames: string[];
    changedFiles: string[];
    workspaceRoot: string;
    explicitChecks?: HarnessAutoCheckName[];
  } & HarnessCheckIntentContext
): HarnessAutoCheckName[] {
  const intent: HarnessCheckIntentContext = {
    ...(options.actClass ? { actClass: options.actClass } : {}),
    ...(options.qualityPassRequested ? { qualityPassRequested: options.qualityPassRequested } : {}),
    ...(options.sliceRequiresBrowser ? { sliceRequiresBrowser: options.sliceRequiresBrowser } : {})
  };
  if (options.explicitChecks && options.explicitChecks.length > 0) {
    return options.explicitChecks.filter((check) =>
      isCheckApplicable(
        check,
        options.sniff,
        options.state,
        options.changedFiles,
        options.registryToolNames,
        options.workspaceRoot,
        { ...intent, explicitDeclaration: true }
      )
    );
  }

  const planned =
    options.milestone === 2
      ? ALL_CHECKS.filter(
          (check) =>
            (STATIC_CHECKS.has(check) || check === "stack_runnable_preflight") &&
            milestoneAllows(check, options.milestone) &&
            isCheckApplicable(
              check,
              options.sniff,
              options.state,
              options.changedFiles,
              options.registryToolNames,
              options.workspaceRoot,
              intent
            )
        )
      : ALL_CHECKS.filter(
          (check) =>
            milestoneAllows(check, options.milestone) &&
            isCheckApplicable(
              check,
              options.sniff,
              options.state,
              options.changedFiles,
              options.registryToolNames,
              options.workspaceRoot,
              intent
            )
        );
  return withBehavioralVerifyAutoEyes(planned, options);
}

/**
 * The planner is intentionally subtractive: applicability still comes
 * from the existing router, but fresh pass OR infrastructure skip removes a
 * check. A product fail stays eligible for retry; an infra skip does not.
 */
export async function planHarnessAutoChecksFromEvidence(
  options: {
    milestone: AutoVerifyMilestone;
    sniff: VerificationSniff;
    registryToolNames: string[];
    changedFiles: string[];
    workspaceRoot: string;
    ledger: EvidenceLedger;
    explicitChecks?: HarnessAutoCheckName[];
  } & HarnessCheckIntentContext
): Promise<HarnessAutoCheckName[]> {
  const applicable = planHarnessAutoChecks({
    ...options,
    state: createQaGateState()
  });
  const satisfied = await Promise.all(
    applicable.map(async (check) =>
      hasFreshVerificationSatisfied({
        ledger: options.ledger,
        workspaceRoot: options.workspaceRoot,
        checkId: check,
        subjects: options.changedFiles
      })
    )
  );
  return applicable.filter((_, index) => !satisfied[index]);
}

// ── Done-gate proportionality (ChangeMagnitude → EvidenceRequirementTier) ──

/** How much verification the strict done gate may demand before completion. */
export type EvidenceRequirementTier = "none" | "trivial" | "standard" | "major";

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
