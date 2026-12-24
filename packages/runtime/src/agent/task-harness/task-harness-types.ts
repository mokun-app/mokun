/**
 * Submit-scoped run snapshot.
 *
 * One object per user submit, stored on `LoopTurnContext`. Interrupt-capable
 * planes read this — they must not each re-parse “fix” / “mach weiter”.
 * Not a new policy plane: occupancy still comes from `isSparseWorkspace`,
 * serving-class from the live provider URL + reliability tier.
 */

import type { DeliverableFamily } from "./task-harness-deliverable-view.js";
import type { RunGoal } from "../orchestrator/run-goal-policy.js";

export type { RunGoal };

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

export interface TaskHarnessContext {
  largeTask: boolean;
  greenfield: boolean;
  specMarkdownPaths: string[];
  occupancy: WorkspaceOccupancy;
  actClass: UserActClass;
  servingClass: ServingClass;
  /**
   * User asked for a quality / god-file / maintainability pass this submit.
   * Arms quality-scan **error** on 650+ JS even for files this session did not grow.
   */
  qualityPassRequested: boolean;
  /**
   * Language-free /goal pin (composer / slash / chip) or classified
   * `until_done`. Open-work must not yield while this is true.
   */
  untilDonePinned: boolean;
  /**
   * Pure web-research ask: the answer is information, not a disk change or a
   * planned deliverable. Drives the `[RESEARCH MODE]` tail (a view of `ask`).
   */
  researchOnly: boolean;
  /**
   * What the submit asks of the web: a data `collection` (profiles, listings,
   * posts), a `research` lookup, or `none`. The one owner of this reading — the
   * final-turn gates and web-collection steering read it, never the raw text.
   */
  webIntent: SubmitWebIntent;
  /**
   * Chat: the spec-driven artifact family the request reads as (dashboard,
   * planner, tracker, whiteboard) — a routing hint, never a gate
   * (`task-harness-deliverable-view.ts`). Absent when nothing matches.
   */
  deliverableFamily?: DeliverableFamily;
  /**
   * True when the semantic views ran (an embedder was available). Without it
   * every view sits at its fail-open default — consumers that act on a view's
   * positive evidence check this first.
   */
  semanticViews?: boolean;
  /**
   * Initial run goal, a view of `actClass` plus investigate phrasing. The
   * `run_goal` override tool mutates `LoopTurnContext.runGoal`, never this.
   */
  runGoal: RunGoal;
  /**
   * Who decided `runGoal`. Only `default` is not a classification: it is the
   * fail-open `change` an undecided submit starts from.
   */
  runGoalSource: RunGoalSource;
}

/** See `TaskHarnessContext.runGoalSource`. */
export type RunGoalSource = "act_class" | "overlay" | "default";

/** See `TaskHarnessContext.webIntent`. */
export type SubmitWebIntent = "research" | "collection" | "none";

/** Neutral snapshot for `new LoopTurnContext()` tests that skip bootstrap. */
export function defaultTaskHarnessContext(): TaskHarnessContext {
  return {
    largeTask: false,
    greenfield: false,
    specMarkdownPaths: [],
    occupancy: "existing",
    actClass: "bounded_act",
    servingClass: "local_fragile",
    qualityPassRequested: false,
    untilDonePinned: false,
    researchOnly: false,
    webIntent: "none",
    runGoal: "change",
    runGoalSource: "default"
  };
}
