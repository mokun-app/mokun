import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { scaleToolBudget } from "../utils/tool-call-context.js";
import { countTokens, truncateToTokenLimit } from "../utils/tokenizer.js";

/**
 * The single budget-aware renderer for the prompt's project layer.
 * Every plan-store block (acceptance contract, slice plan, project map,
 * implementation plan, spec summary, contract map, repo context
 * map, playbooks) is declared as one prioritized block; this renderer decides
 * what actually reaches the prompt under one token budget instead of nine
 * formatters emitting independently until the context drowns.
 */
export interface ProjectLayerBlock {
  id: string;
  /** Lower = more important. Priority 0–1 blocks are never dropped. */
  priority: number;
  text: string;
}

/**
 * Token budget of the whole project layer at the default window; a hand-set
 * round figure (not measured) that {@link resolveProjectLayerBudgetTokens}
 * scales with the live prompt budget.
 */
export const DEFAULT_PROJECT_LAYER_BUDGET_TOKENS = 6_000;

/**
 * The layer budget for one submit: scaled from the default by the live prompt
 * budget (`resolveEffectivePromptBudget`). Resolved once per submit at
 * bootstrap — the layer lands in history append-only, so it must not follow
 * per-turn changes. An unknown budget is the default window, never the ambient
 * tool-call budget.
 */
export function resolveProjectLayerBudgetTokens(promptBudgetTokens: number | undefined): number {
  return scaleToolBudget(
    DEFAULT_PROJECT_LAYER_BUDGET_TOKENS,
    promptBudgetTokens ?? DEFAULT_MAX_CONTEXT_TOKENS
  );
}

const NEVER_DROP_PRIORITY = 1;
/**
 * A kept-but-truncated block retains at least this much signal — and below it a
 * block is not worth building, so producers use it as their floor too.
 */
export const MIN_PROJECT_LAYER_BLOCK_TOKENS = 240; // @provenance design
const MIN_TRUNCATED_TOKENS = MIN_PROJECT_LAYER_BLOCK_TOKENS;

/**
 * On-disk plan stores: every serving class gets the two-line pointer (heading
 * plus where the store lives); the model reads the entries through its tools on
 * demand. Their first two lines are written to be that pointer.
 */
export const POINTER_LAYER_IDS = new Set(["project-map", "contract-map", "contract-drift"]);

/**
 * Other derived project-context ids. On capable/hosted these compact to a
 * two-line pointer in history; incident playbooks (greenfield bootstrap,
 * localization) stay full.
 */
export const DERIVED_CONTEXT_LAYER_IDS = new Set([
  "repo-context-map",
  "spec-harness",
  "workplan",
  "acceptance-contract"
]);

export interface RenderProjectLayerOptions {
  /** Capable/hosted: keep a two-line pointer for the other derived blocks too. */
  compactDerived?: boolean;
}

function compactDerivedLayerText(text: string): string {
  const lines = text
    .trim()
    .split("\n")
    .filter((line) => line.trim().length > 0);
  if (lines.length <= 2) return text.trim();
  return lines.slice(0, 2).join("\n");
}

export interface RenderedProjectLayer {
  blocks: string[];
  /**
   * Block ids for `blocks`, same order. Callers identify each emitted block by
   * id. Injection is append-only history (`addSystemNoticeOnce`): an unchanged
   * snapshot is a no-op; a changed snapshot appends. Do not re-serve these
   * blocks from the ephemeral tail.
   */
  keptIds: string[];
  dropped: string[];
  budgetTokens: number;
  usedTokens: number;
}

/**
 * Tokens still available to a block that has not been declared yet.
 *
 * Producers that render to their OWN budget (the repo context map binary-searches
 * a file list to fill one) must size against the layer they land in, or the
 * renderer silently truncates work that was expensive to build. Asking the
 * renderer keeps the accounting in one place instead of each producer guessing.
 *
 * Exact for a block declared last at the lowest priority — the common case, and
 * the only one it is used for; conservative otherwise, since a higher-priority
 * block declared later would win some of these tokens back.
 */
export function remainingProjectLayerTokens(
  declared: readonly ProjectLayerBlock[],
  budgetTokens: number
): number {
  const used = declared
    .filter((block) => block.text.trim().length > 0)
    .reduce((sum, block) => sum + countTokens(block.text), 0);
  return Math.max(0, budgetTokens - used);
}

export function renderProjectLayer(
  blocks: readonly ProjectLayerBlock[],
  budgetTokens: number,
  options: RenderProjectLayerOptions = {}
): RenderedProjectLayer {
  const present = blocks
    .filter((block) => block.text.trim().length > 0)
    .map((block) =>
      POINTER_LAYER_IDS.has(block.id) ||
      (options.compactDerived && DERIVED_CONTEXT_LAYER_IDS.has(block.id))
        ? { ...block, text: compactDerivedLayerText(block.text) }
        : block
    );
  // Budget by priority, emit in declared order (prompt order is meaningful).
  const byPriority = [...present].sort((a, b) => a.priority - b.priority);
  const kept = new Map<string, string>();
  const dropped: string[] = [];
  let used = 0;

  for (const block of byPriority) {
    const cost = countTokens(block.text);
    if (used + cost <= budgetTokens) {
      kept.set(block.id, block.text);
      used += cost;
      continue;
    }
    const remaining = budgetTokens - used;
    const mustKeep = block.priority <= NEVER_DROP_PRIORITY;
    if (mustKeep || remaining >= MIN_TRUNCATED_TOKENS) {
      const limit = Math.max(remaining, mustKeep ? MIN_TRUNCATED_TOKENS : remaining);
      const truncated = truncateToTokenLimit(block.text, limit);
      if (truncated.trim().length > 0) {
        kept.set(block.id, truncated);
        used += countTokens(truncated);
        continue;
      }
    }
    dropped.push(block.id);
  }

  const emitted = present.filter((block) => kept.has(block.id));
  return {
    blocks: emitted.map((block) => kept.get(block.id)!),
    keptIds: emitted.map((block) => block.id),
    dropped,
    budgetTokens,
    usedTokens: used
  };
}
