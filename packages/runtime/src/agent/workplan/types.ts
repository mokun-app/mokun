import type { Requirement } from "../evidence/types.js";

/** A verification a slice can require, named by the tool that runs it. */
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

/** Pre-session location; adopted (moved) by the first session that loads a plan. */
export const WORKPLAN_REL = ".mokun/workplan.json";

/**
 * Where one conversation's workplan lives. The plan is task state: a new
 * non-follow-up request supersedes the active epoch, and the done gate reads
 * its requirements — so two chats in one checkout must never share it.
 * `sessionId: ""` is the single-conversation host (headless, evals).
 */
export interface WorkplanScope {
  workspaceRoot: string;
  sessionId: string;
}

export interface WorkplanLayoutIntent {
  path: string;
  role?: string;
  note?: string;
  package?: string;
}

export interface WorkplanStep {
  id: string;
  title: string;
  requirements: Requirement[];
  notes?: string[];
  /** Absorbed from WorkSlice — a step without these is a plain plan step. */
  allowedPatterns?: string[];
  acceptanceChecks?: string[];
  requiredHarnessChecks?: HarnessCheckName[];
  /** Absorbed from ImplementationPlanStep. */
  status?: "pending" | "active" | "done" | "cancelled";
  /** The slice was left behind while the project's tests could not run: not verified. */
  unverified?: true;
}

export interface WorkplanEpoch {
  id: string;
  goal: string;
  openedAt: string;
  updatedAt: string;
  status: "active" | "completed" | "superseded";
  steps: WorkplanStep[];
  layout: WorkplanLayoutIntent[];
  conventions: string[];
  migratedFrom?: string[];
  /** Replaces SlicePlanState.activeIndex when slice-scoped steps exist. */
  activeStepId?: string;
  /** Spec markdown paths the goal was distilled from. */
  specSources?: string[];
}

export interface Workplan {
  schemaVersion: 2;
  activeEpochId: string | null;
  epochs: WorkplanEpoch[];
}
