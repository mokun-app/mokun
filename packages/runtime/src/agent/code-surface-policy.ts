/**
 * Code-mode demand surface — one plane for which builtin families are on the
 * wire from turn 0. Mid-session family grow busts KV.
 *
 * Chat keeps its own group/intent plan. The chat HTML/dashboard stack and
 * Office renderers (Word/Excel/PPT) stay out of the code capability pool.
 * Analysis and image tools remain on the stable code surface. The complete
 * pool is cold-pinned; `narrated_missing` / `tool_failure` refresh is the
 * invariant-recovery path, not a routing plan.
 */

import { WRITE_GATED_VERIFIER_WIRE_TOOLS } from "./harness-check-plan.js";

/**
 * Verification capabilities owned by the QA harness. The canonical
 * `workspace_verify_project` frontdoor is on the code surface; these legacy
 * check names remain here for auto-verify ordering and evidence compatibility.
 */
export const CODE_HEAVY_QA_TOOLS = [
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_perf_scan",
  "workspace_quality_scan",
  "workspace_verify_project",
  "workspace_browser_verify"
] as const;

/**
 * Legacy static/smoke check names — retained for auto-verify/evidence
 * compatibility, but excluded from the normal code-mode wire surface.
 */
export const CODE_LIGHT_QA_TOOLS = [
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_web_smoke"
] as const;

/**
 * Builtins with no coding use that stay on the CHAT surface only: web-page
 * monitoring, skill authoring. Memory, analysis, downloads and indexing stay on the code wire.
 */
export const CODE_MODE_NON_CODING_EXCLUSIONS = new Set([
  "web_monitor",
  "synthesize_skill",
  "draft_email",
  "suggest_followups",
  "show_places",
  // A chat transcript marker, not coding work.
  "mark_chapter"
]);

/**
 * Single owner for code-mode legacy/frontdoor exclusions. These definitions
 * remain executable for direct invariant recovery, auto-verify, and legacy
 * callers, but are never offered on the normal complete code-mode surface.
 * Canonical frontdoors remain visible and inherit into sub-agent surfaces.
 */
export const CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS = new Set([
  // Behind `workspace_ls pattern=…`.
  "workspace_glob",
  // The WORKSPACE block names the root.
  "workspace_pwd",
  // Behind `workspace_navigate mode=references` (SCIP when indexed, else the language server).
  "scip_index_workspace",
  // Behind `workspace_verify_project` (its `environment` check).
  "workspace_environment_check",
  // Memories reach the model with each submit (memory plane); `extract_memory` saves them.
  "recall_memories",
  // Behind `workspace_navigate mode=…` (NAVIGATE_MODE_HANDLERS).
  "workspace_find_references",
  "workspace_read_symbol",
  "workspace_search_structural",
  "search_project_knowledge",
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_quality_scan",
  "workspace_perf_scan",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_web_smoke",
  "workspace_package_security_check",
  "shell_read",
  "shell_wait",
  "shell_stdin",
  "shell_kill",
  "shell_list",
  // Behind `session action=…`.
  "list_sessions",
  "read_session",
  "send_session_message",
  "suggest_side_task",
  "project_map",
  "workspace_reduce",
  "workspace_read_skeleton",
  "web_collect",
  "web_scrape"
]);

/** Full internal QA family (heavy + light), not a second code-mode frontdoor. */
export const CODE_VERIFY_PIN_TOOLS = [...CODE_HEAVY_QA_TOOLS, ...CODE_LIGHT_QA_TOOLS] as const;

/**
 * Always-on coding micro-core (Claude Code / Codex shape).
 *
 * Read / search / edit / shell + write-gated verify — still the micro-core.
 * Planning / full verify / analysis / image / runtime are also
 * cold-pinned (`resolveFullCodeSurfacePins`). Background-task control is the
 * `shell_task` frontdoor; the legacy shell_read/wait/stdin/kill/list names are
 * excluded above. Pin membership never gates visibility. The chat
 * HTML/dashboard stack and Office renderers remain chat-only.
 */
export const CODE_MICRO_CORE_TOOLS = [
  "workspace_ls",
  "workspace_read",
  "workspace_search",
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "workspace_edit_anchored",
  "shell_exec",
  ...WRITE_GATED_VERIFIER_WIRE_TOOLS
] as const;

export function resolveCodeMicroCorePins(availableNames: Iterable<string>): string[] {
  const available = new Set(availableNames);
  return CODE_MICRO_CORE_TOOLS.filter((name) => available.has(name));
}

/** Planning tools — cold-pinned on every code surface. */
export const CODE_PLANNING_TOOLS = [
  "update_todo_list",
  "workplan",
  "workspace_bootstrap_stack"
] as const;

/**
 * Analysis schema. Cold-pinned on every code surface.
 * The chat HTML/dashboard stack, Office renderers and the non-coding tools
 * (`CODE_MODE_NON_CODING_EXCLUSIONS`, incl. image generation) stay out of the
 * code pool; `workspace_create` / `workspace_append` stay on the coding
 * micro-core.
 */
export const CODE_DEMAND_ONLY_TOOLS = new Set<string>(["run_analysis"]);

const SNAKE_TOOL_RE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi;

/** Snake_case tokens in text that match a known policy tool name. */
export function extractMentionedPolicyTools(
  text: string,
  knownNames: ReadonlySet<string>
): string[] {
  const tokens = text.match(SNAKE_TOOL_RE);
  if (!tokens) return [];
  const found = new Set<string>();
  for (const token of tokens) {
    const name = token.toLowerCase();
    if (knownNames.has(name)) found.add(name);
  }
  return [...found];
}

/** Runtime tools pinned on the full code surface. */
export const CODE_FULL_RUNTIME_PINS = ["web_fetch", "shell_start"] as const;

/**
 * Complete builtin code capability pool for every serving class.
 * Byte-stable prefix — no intent regex, no mid-session family grow.
 * Pin sets are ordering/diagnostics, not a smaller visibility subset.
 */
export function resolveFullCodeSurfacePins(): CodeSurfacePinSets {
  return {
    demandPins: [...CODE_DEMAND_ONLY_TOOLS],
    planningPins: [...CODE_PLANNING_TOOLS],
    verifyPins: [...CODE_VERIFY_PIN_TOOLS],
    runtimePins: [...CODE_FULL_RUNTIME_PINS]
  };
}

export interface CodeSurfacePinSets {
  /** Analysis tools on the code surface. */
  demandPins: string[];
  /** Planning tools (`update_todo_list`, `workplan`, bootstrap). */
  planningPins: string[];
  /** Heavy + light QA tools. */
  verifyPins: string[];
  /**
   * Runtime pins (`web_fetch`, `shell_start`).
   * `web_search` / `shell_exec` stay unconditional in prepare-tools.
   */
  runtimePins: string[];
}

/**
 * Refresh reason for the post-first-write verifier invariant refresh
 * (`execute-tools-post-batch.ts`). Every non-initial reason is demand-driven in
 * `prepareControllerTools`; the `narrated_missing` prefix files it with the
 * other surface-miss recoveries in traces and the live-eval plane matcher.
 */
export const CODE_VERIFIER_REFRESH_REASON = "narrated_missing_verifier";

/**
 * Canonical verifier frontdoors the refresh query names. Demand-driven refresh
 * pins every capability-pool tool NAMED in the query; legacy check names stay
 * executable for auto-verify/evidence but are not refresh targets.
 */
export const CODE_VERIFIER_REFRESH_TOOLS = [
  "workspace_verify_project",
  "workspace_browser_verify"
] as const;

/** Context text for the verifier refresh, so the reranker still sees why it happened. */
export function codeVerifierRefreshQuery(reason?: string): string {
  const names = CODE_VERIFIER_REFRESH_TOOLS.join(" ");
  return reason?.trim() ? `${reason.trim()}\n${names}` : names;
}
