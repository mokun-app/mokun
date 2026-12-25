// The plain vocabularies of a submit that every layer reads: how full the
// workspace is, what the user asked for, how the model is served, which kind a
// sub-agent is, which kind a control signal is and how much proof a finish needs.

export type WorkspaceOccupancy = "empty" | "sparse" | "existing";

/**
 * What the *user* asked this submit to do.
 * `greenfield_build` also requires empty/sparse occupancy — message language
 * alone is not enough on a live tree.
 */
export type UserActClass = "ask" | "bounded_act" | "until_done" | "bug_report" | "greenfield_build";

/**
 * How this submit is served — never a model-id fork (`gpt-5.6`, …).
 * Loopback + unknown/fragile → local_fragile (KV-safe defaults).
 */
export type ServingClass = "local_fragile" | "local_capable" | "hosted";

/**
 * Sub-agent types. `explore` is read-only (investigate, locate, review, plan);
 * `general` gets the parent's code surface minus the sub-agent tools.
 */
export type SubAgentType = "explore" | "general";

export type ControlSignalKind =
  | "safety_block"
  | "recovery"
  | "verification_follow_up"
  | "task_follow_up"
  | "optimization_nudge"
  | "informational_note";

/** How much verification the strict done gate may demand before completion. */
export type EvidenceRequirementTier = "none" | "trivial" | "standard" | "major";
