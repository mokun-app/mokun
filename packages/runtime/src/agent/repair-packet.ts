import { defaultCheckRank } from "./verification-check-family.js";

export interface RepairPacketFinding {
  message: string;
  file?: string;
}

export interface RepairPacketCheckResult {
  check: string;
  success: boolean;
  summary: string;
  findings: RepairPacketFinding[];
}

export interface RepairInstruction {
  id: string;
  check: string;
  failure: string;
  observed: string[];
  expected: string;
  targets: string[];
  required_next_action: string;
  forbidden_actions: string[];
}

export interface RepairPacket {
  version: 1;
  status: "repair_required";
  failures: RepairInstruction[];
}

function expectedForCheck(check: string): string {
  switch (check) {
    case "behavioral_verify":
      return "Every requested interaction and state-transition assertion passes without console errors.";
    case "workspace_integration_check":
      return "All entry files, imports, scripts, styles, and boot calls are wired to existing targets.";
    case "workspace_standalone_html_policy":
      return "The standalone HTML deliverable runs from file:// without module scripts, fetch, workers or other file-protocol hazards.";
    case "workspace_verify_project":
      return "The project build, typecheck, lint, and applicable tests pass.";
    case "workspace_package_security_check":
      return "Dependency and lifecycle-script policy checks pass without high-risk findings.";
    case "regression_ledger":
      return "Every saved user-reported regression passes.";
    default:
      return "The deterministic verifier returns success=true with no error findings.";
  }
}

function nextActionForCheck(check: string, targets: string[]): string {
  const target = targets[0] ? ` in ${targets[0]}` : "";
  if (check === "behavioral_verify" || check === "regression_ledger") {
    return `Read the state-transition symbol implicated by the failed assertion${target}; explain the cause, then apply one targeted edit.`;
  }
  if (targets.length > 0) {
    return `Read the cited file${target}, fix the first reported deterministic failure, then stop editing until Mokun re-verifies.`;
  }
  return "Inspect the first reported failure, make one minimal corrective edit, then stop editing until Mokun re-verifies.";
}

/**
 * Structured repair data for the failed checks. Ordering is general check
 * family (`verification-check-family.ts`) after "has a file target" — it never
 * reads the user's text; ask-aware emphasis belongs to the rendered done-gate
 * control (`verification-enablement.ts`).
 */
export function buildRepairPacket(results: RepairPacketCheckResult[]): RepairPacket | null {
  const failed = results.filter((result) => !result.success);
  if (failed.length === 0) return null;
  const ranked = [...failed].sort((a, b) => {
    const aTargets = a.findings.some((f) => f.file) ? 0 : 1;
    const bTargets = b.findings.some((f) => f.file) ? 0 : 1;
    if (aTargets !== bTargets) return aTargets - bTargets;
    return defaultCheckRank(a.check) - defaultCheckRank(b.check);
  });
  return {
    version: 1,
    status: "repair_required",
    failures: ranked.map((result, index) => {
      const targets = [
        ...new Set(
          result.findings
            .map((finding) => finding.file?.trim())
            .filter((file): file is string => Boolean(file))
        )
      ];
      const forbidden = [
        "claim completion or verification",
        "rerun verification without changing code",
        "edit unrelated files"
      ];
      if (result.check === "behavioral_verify" || result.check === "regression_ledger") {
        forbidden.push("change labels or key bindings without reproducing the state transition");
      }
      return {
        id: `repair-${index + 1}`,
        check: result.check,
        failure: result.summary,
        observed:
          result.findings.length > 0
            ? result.findings.map((finding) => finding.message)
            : [result.summary],
        expected: expectedForCheck(result.check),
        targets,
        required_next_action: nextActionForCheck(result.check, targets),
        forbidden_actions: forbidden
      };
    })
  };
}
