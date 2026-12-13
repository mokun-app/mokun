import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { GuardDefinition } from "./types.js";

const DEFINITIONS: GuardDefinition[] = [
  {
    id: "pre_tool_use_hook",
    tier: "deny",
    strictnessClass: "universal",
    evidence: {
      kind: "contract",
      note: "The user's own hook decides; the harness only honours it."
    },
    description: "A user PreToolUse hook blocked the call (exit 2 / decision block)"
  },
  {
    id: "stop_hook",
    tier: "deny",
    strictnessClass: "universal",
    evidence: {
      kind: "contract",
      note: "The user's own Stop hook decides; the harness only honours it."
    },
    description:
      "The user's Stop hook refused completion (final-turn gate; reason via history notice, finite retry budget)"
  },
  {
    id: "path_boundary",
    tier: "deny",
    strictnessClass: "universal",
    evidence: { kind: "safety", note: "Keeps file access inside the workspace and sandbox." },
    description: "Workspace and sandbox path boundary"
  },
  {
    id: "skill_package_scope",
    tier: "deny",
    strictnessClass: "universal",
    evidence: {
      kind: "contract",
      note: "A skill package is read-only to the run that activates it."
    },
    description: "Active skill package boundary"
  },
  {
    id: "skill_artifact_scope",
    tier: "deny",
    strictnessClass: "universal",
    evidence: {
      kind: "contract",
      note: "A skill's declared deliverable boundary is part of its contract."
    },
    description: "Active skill deliverable boundary"
  },
  {
    id: "skill_disallowed_tool",
    tier: "deny",
    strictnessClass: "universal",
    evidence: { kind: "contract", note: "The skill frontmatter declares which tools it forbids." },
    description:
      "Tool the active skill declared in disallowed-tools (call-time; surface stays fixed)"
  },
  {
    id: "skill_deliverable_scope",
    tier: "deny",
    strictnessClass: "universal",
    evidence: {
      kind: "contract",
      note: "A skill-owned deliverable belongs in skill_output/ by contract."
    },
    description: "Skill-owned deliverable must land in skill_output/"
  },
  {
    id: "permission_gate",
    tier: "await_authorization",
    strictnessClass: "universal",
    evidence: { kind: "safety", note: "The user decides which risky actions run." },
    description: "User-controlled permission boundary"
  },
  {
    id: "workspace_create_existing",
    tier: "recoverable_block",
    stickyRecoverable: true,
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "safety",
      note: "Only an empty payload is refused, because it would wipe the file."
    },
    description: "Creation target already exists"
  },
  {
    id: "modified_read_loop",
    tier: "steer",
    failOpen: true,
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Re-reading a file after editing is guessed to be a loop; no eval isolates it."
    },
    description: "Repeated post-edit read (steer — do not hard-block)"
  },
  {
    id: "explore_budget",
    tier: "steer",
    failOpen: true,
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Long explore-only runs are guessed to stall; the pooled ablation saw fewer turns on long-context tasks without isolating this guard."
    },
    description: "Consecutive explore-only turn budget (steer — do not hard-block)"
  },
  {
    id: "renderer_owned_write",
    tier: "recoverable_block",
    stickyRecoverable: true,
    strictnessClass: "universal",
    evidence: { kind: "safety", note: "A generic write would corrupt a file a renderer owns." },
    description:
      "Generic file write onto a renderer-owned file (Office file/sidecar, whiteboard spec)"
  },
  {
    id: "untrusted_content_in_high_risk_action",
    tier: "recoverable_block",
    stickyRecoverable: true,
    strictnessClass: "universal",
    evidence: {
      kind: "safety",
      note: "Instructions from external content must not drive shell or high-risk writes."
    },
    description: "Externally sourced instruction reused in shell or high-risk write"
  },
  {
    id: "verify_repeat_cached",
    tier: "recoverable_block",
    stickyRecoverable: true,
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "A session re-ran an identical passing browser verify ~25 times; an unchanged tree cannot answer differently."
    },
    description:
      "Identical passing browser verify with no workspace write since — answered from the cached result, no new run"
  },
  {
    id: "verify_thrash_read_first",
    tier: "recoverable_block",
    stickyRecoverable: true,
    failOpen: true,
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Reading the source after repeated verify failures is a workflow preference; no eval measured it."
    },
    description:
      "Repeated browser-verify failures without reading the HTML/script source first (steered toward a workspace_read; never a hard block)"
  },
  {
    id: "tabular_read_redirect",
    tier: "recoverable_block",
    stickyRecoverable: true,
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "Dumping a whole table into chat floods the context; run_analysis reads it in place."
    },
    description:
      "Tabular / attachment bulk reads redirect to run_analysis instead of dumping the table into chat"
  }
];

export const DEFAULT_GUARD_REGISTRY = new Map(
  DEFINITIONS.map((definition) => [definition.id, definition] as const)
);

/**
 * The registered definition of `id`. An unknown id is a wiring bug: it resolves
 * to a definition that never intervenes and is reported once per id, so a typo
 * cannot mint a guard nobody reviewed. `intervention-surface` and the registry
 * test pin that every id product code uses is registered.
 */
export function getGuardDefinition(id: string): GuardDefinition {
  const known = DEFAULT_GUARD_REGISTRY.get(id);
  if (known) return known;
  // The site carries the id: the reporter dedupes per site, so each id reports once.
  noteSuppressedError(`guard-registry.unregistered:${id}`, new Error(id), "best-effort");
  return {
    id,
    tier: "steer",
    strictnessClass: "fragile_baseline",
    evidence: { kind: "unmeasured", note: "Unregistered guard id; never intervenes." },
    description: "Unregistered guard (no-op)",
    unregistered: true
  };
}
