import { readHarnessOwnedText } from "../tools/workspace-write/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Legacy `.mokun/acceptance-contract.json` reader. Nothing writes this file
 * any more: done evidence is owned by the workplan (authored slice
 * requirements + change-shape sniff), and keyword-derived criteria from
 * the user text were a second task-shape classifier beside
 * `TaskHarnessContext`. Existing files are still read by the workplan
 * migration (goal text).
 */
export const ACCEPTANCE_CONTRACT_REL = ".mokun/acceptance-contract.json";

export type AcceptanceEvidence =
  | "behavioral_verify"
  | "standalone_html_policy"
  | "integration_check"
  | "project_verify"
  | "source_review";

export interface AcceptanceCriterion {
  id: string;
  description: string;
  evidence: AcceptanceEvidence;
  blocking: boolean;
  source: "request" | "follow_up" | "baseline";
}

export interface AcceptanceContract {
  version: 1;
  /**
   * Task epoch: a new top-level request opened a new epoch; follow-ups
   * kept it. Requirements from different epochs never mixed.
   */
  epochId?: string;
  request: string;
  updatedAt: string;
  criteria: AcceptanceCriterion[];
}

export function loadAcceptanceContract(workspaceRoot: string): AcceptanceContract | null {
  try {
    const raw = readHarnessOwnedText(workspaceRoot, ACCEPTANCE_CONTRACT_REL);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as AcceptanceContract;
    return parsed?.version === 1 && Array.isArray(parsed.criteria) ? parsed : null;
  } catch (error) {
    noteSuppressedError("acceptance-contract.loadAcceptanceContract", error, "probe");
    return null;
  }
}
