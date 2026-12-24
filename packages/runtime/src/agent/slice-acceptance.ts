import { pathMatchesScopePatterns, type WorkSlice } from "./slice-orchestrator.js";
import {
  hasFreshVerificationPass,
  requirementForVerification
} from "./evidence/verification-evidence.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import type { RequirementStore } from "./evidence/requirement-store.js";
import type { AdvisoryRunControl } from "./orchestrator/phases/types.js";
import { dynamicEvidenceScope } from "./orchestrator/recovery/recovery-evidence-scope.js";

export type HarnessCheckName =
  | "workspace_consistency_check"
  | "workspace_contract_check"
  | "workspace_integration_check"
  | "workspace_asset_integration_check"
  | "workspace_standalone_html_policy"
  | "workspace_web_smoke"
  | "workspace_browser_verify"
  | "behavioral_verify"
  | "workspace_verify_project"
  | "workspace_package_security_check"
  | "workspace_quality_scan"
  | "workspace_perf_scan";

export interface SliceAcceptanceResult {
  satisfied: boolean;
  missing: HarnessCheckName[];
  missingLabels: string[];
}

const CHECK_LABELS: Record<HarnessCheckName, string> = {
  workspace_consistency_check: "workspace_consistency_check",
  workspace_contract_check: "workspace_contract_check",
  workspace_integration_check: "workspace_integration_check",
  workspace_asset_integration_check: "workspace_asset_integration_check",
  workspace_standalone_html_policy: "workspace_standalone_html_policy",
  workspace_web_smoke: "workspace_web_smoke",
  workspace_browser_verify: "workspace_browser_verify",
  behavioral_verify: "behavioral browser verify (evaluate + optional clicks)",
  workspace_verify_project: "workspace_verify_project",
  workspace_package_security_check: "workspace_package_security_check",
  workspace_quality_scan: "workspace_quality_scan",
  workspace_perf_scan: "workspace_perf_scan"
};

const ACCEPTANCE_TEXT_TO_CHECK: Array<{ re: RegExp; check: HarnessCheckName }> = [
  { re: /workspace_consistency_check/i, check: "workspace_consistency_check" },
  { re: /workspace_contract_check/i, check: "workspace_contract_check" },
  { re: /workspace_integration_check/i, check: "workspace_integration_check" },
  { re: /workspace_asset_integration_check/i, check: "workspace_asset_integration_check" },
  { re: /workspace_standalone_html_policy/i, check: "workspace_standalone_html_policy" },
  { re: /workspace_web_smoke/i, check: "workspace_web_smoke" },
  { re: /workspace_browser_verify|behavioral/i, check: "behavioral_verify" },
  { re: /workspace_verify_project/i, check: "workspace_verify_project" },
  { re: /workspace_package_security_check/i, check: "workspace_package_security_check" },
  { re: /workspace_quality_scan/i, check: "workspace_quality_scan" },
  { re: /workspace_perf_scan/i, check: "workspace_perf_scan" }
];

export function parseHarnessCheckFromAcceptance(text: string): HarnessCheckName | null {
  for (const entry of ACCEPTANCE_TEXT_TO_CHECK) {
    if (entry.re.test(text)) return entry.check;
  }
  return null;
}

export function resolveSliceRequiredChecks(slice: WorkSlice): HarnessCheckName[] {
  if (slice.requiredHarnessChecks && slice.requiredHarnessChecks.length > 0) {
    return [...slice.requiredHarnessChecks];
  }
  const fromText = slice.acceptanceChecks
    .map(parseHarnessCheckFromAcceptance)
    .filter((check): check is HarnessCheckName => check !== null);
  if (fromText.length > 0) return [...new Set(fromText)];
  return ["workspace_verify_project"];
}

/**
 * The workspace tool that has to exist for a check to be producible at all.
 *
 * Only the registry dimension — deliberately NOT the full
 * `isHarnessCheckApplicable`, which additionally needs a `VerificationSniff`
 * this path does not have. Rule 3 of the audit is about availability: a gate
 * must not name a tool the model cannot call. Shape-based applicability stays
 * where it already lives (`verification-router`).
 */
const CHECK_BACKING_TOOL: Partial<Record<HarnessCheckName, string>> = {
  behavioral_verify: "workspace_browser_verify"
};

/** The tool the model calls to produce this check's evidence. */
export function checkBackingTool(check: HarnessCheckName): string {
  return CHECK_BACKING_TOOL[check] ?? check;
}

function isCheckReachable(check: HarnessCheckName, registryToolNames: string[]): boolean {
  return registryToolNames.includes(checkBackingTool(check));
}

/**
 * Slice satisfaction is a query for fresh pass evidence — "ran" is not a
 * concept, and a failed check is never done.
 */
export async function evaluateSliceAcceptanceFromEvidence(options: {
  slice: WorkSlice;
  ledger: EvidenceLedger;
  workspaceRoot: string;
  changedFiles: string[];
  requirements?: RequirementStore;
  /**
   * Tools on the surface. Required checks are derived from acceptance TEXT
   * (`parseHarnessCheckFromAcceptance`) or default to `workspace_verify_project`
   * — neither knows whether that tool is registered, while
   * `formatSliceAcceptanceBlocker` names it to the model. It
   * filters through `isHarnessCheckApplicable`. Omitted means "unknown registry": no
   * filtering.
   */
  registryToolNames?: string[];
}): Promise<SliceAcceptanceResult> {
  const declared = resolveSliceRequiredChecks(options.slice);
  const registry = options.registryToolNames;
  const required =
    registry === undefined
      ? declared
      : declared.filter((check) => isCheckReachable(check, registry));
  // Ask about the files THIS slice concerns, not every file the run touched
  // Same rule and same matcher as the workplan evaluator.
  // `allowedPatterns` is required by the type but slices also arrive from disk
  // and from older sessions; a missing scope must fall back, never throw inside
  // the done gate.
  const patterns = options.slice.allowedPatterns ?? [];
  const scoped = options.changedFiles.filter((file) => pathMatchesScopePatterns(file, patterns));
  const subjects = scoped.length > 0 ? scoped : options.changedFiles;
  for (const check of required) {
    options.requirements?.set(requirementForVerification(check, subjects));
  }
  const passes = await Promise.all(
    required.map((check) =>
      hasFreshVerificationPass({
        ledger: options.ledger,
        workspaceRoot: options.workspaceRoot,
        checkId: check,
        subjects
      })
    )
  );
  const missing = required.filter((_, index) => !passes[index]);
  return {
    satisfied: missing.length === 0,
    missing,
    missingLabels: missing.map((check) => CHECK_LABELS[check])
  };
}

/** The open acceptance checks of a slice, as the advisory run-control that asks for them. */
export function sliceAcceptanceAdvisory(
  slice: WorkSlice,
  result: SliceAcceptanceResult
): AdvisoryRunControl {
  return {
    kind: "advisory",
    family: "verification_follow_up",
    summary: `Slice "${slice.title}" still has open machine-checkable acceptance.`,
    requiredNextAction: "complete the open acceptance checks before advancing or finishing",
    exitCondition: "every listed check has a fresh passing result",
    evidenceScope: dynamicEvidenceScope(result.missingLabels)
  };
}
