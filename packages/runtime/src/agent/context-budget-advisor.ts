import type { SteeringVerbosity } from "../models/model-runtime-profile.js";
import { formatSteeringGuidance } from "./policy/steering-render.js";

export type ContextBudgetTier = 0 | 60 | 75 | 85;

/**
 * Occupancy at which the model is told the context is filling up.
 * @provenance design — a heads-up, early enough to change habits (duplicate reads, pasted output).
 */
const FILLING_RATIO = 0.6;

/**
 * Occupancy at which the model is told to read and edit only what changed; also where the
 * user-facing level turns `elevated`.
 * @provenance design — the point where whole-tree re-reads stop paying for themselves.
 */
const TARGETED_RATIO = 0.75;

/**
 * Occupancy at which the model is told to wrap up; also where the user-facing level turns
 * `critical`.
 * @provenance design — leaves room for verification and a final answer.
 */
const WRAP_UP_RATIO = 0.85;

/**
 * The user-facing scale every client renders (ring tint, meter fill): `elevated` is the model's
 * "targeted" tier and `critical` its "wrap up" tier, so the person sees the colour change when
 * the model is steered. The "filling up" tier stays model-only: it is a nudge, not a warning.
 */
export type ContextUsageLevel = "normal" | "elevated" | "critical";

export function contextUsageLevel(usedTokens: number, limitTokens: number): ContextUsageLevel {
  if (!(limitTokens > 0) || !(usedTokens > 0)) return "normal";
  const ratio = usedTokens / limitTokens;
  if (ratio >= WRAP_UP_RATIO) return "critical";
  if (ratio >= TARGETED_RATIO) return "elevated";
  return "normal";
}

export interface ContextBudgetNudge {
  tier: ContextBudgetTier;
  /** Rounded occupancy in percent. */
  pct: number;
  budgetTokens: number;
  message: string;
}

/** The one text of a context-budget nudge; digits are locale-independent so the bytes are stable. */
export function renderContextBudget(
  tier: Exclude<ContextBudgetTier, 0>,
  pct: number,
  budgetTokens: number,
  steering: SteeringVerbosity,
  compactionAvailable = true
): string {
  const guidance =
    tier >= 85
      ? compactionAvailable
        ? "Avoid re-reading large files and needless large outputs; older history is compacted automatically when the budget is reached, so the task's own scope decides when to finish."
        : "History can no longer be compacted. Stop broad exploration, finish the step you are on, run its check, and give a concise final answer."
      : tier >= 75
        ? "Prefer targeted reads/edits on changed files only. Batch verification instead of re-reading the whole tree."
        : "Context is filling up — avoid duplicate file reads and long pasted outputs.";
  const full = `[CONTEXT BUDGET — ${pct}% of ~${budgetTokens.toLocaleString("en-US")} tokens] ${guidance}`;
  return formatSteeringGuidance(full, steering);
}

/** Returns a nudge when estimated prompt usage crosses 60% / 75% / 85% of budget. */
export function buildContextBudgetNudge(options: {
  estimatedTokens: number;
  budgetTokens: number;
  lastTier?: ContextBudgetTier;
  /** Capable models get a shortened imperative. */
  steering?: SteeringVerbosity;
  /** False once this turn's compaction attempts are spent: only then may the note ask to converge. */
  compactionAvailable?: boolean;
}): ContextBudgetNudge | null {
  const { estimatedTokens, budgetTokens } = options;
  if (budgetTokens <= 0 || estimatedTokens <= 0) return null;

  const ratio = estimatedTokens / budgetTokens;
  let tier: ContextBudgetTier = 0;
  if (ratio >= WRAP_UP_RATIO) tier = 85;
  else if (ratio >= TARGETED_RATIO) tier = 75;
  else if (ratio >= FILLING_RATIO) tier = 60;
  else return null;

  if (tier <= (options.lastTier ?? 0)) return null;

  const pct = Math.round(ratio * 100);
  return {
    tier,
    pct,
    budgetTokens,
    message: renderContextBudget(
      tier,
      pct,
      budgetTokens,
      options.steering ?? "verbose",
      options.compactionAvailable ?? true
    )
  };
}
