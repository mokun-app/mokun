/**
 * Learned live context windows: what a provider's overflow rejections taught
 * about each model's real n_ctx, and the prompt-budget cap derived from it.
 */

/**
 * Share of a learned live n_ctx the prompt budget may use; the 10 % margin keeps the next
 * assemble clear of the limit the provider rejected. Equal to the Safety Buffer setting's
 * default but deliberately independent of it: a learned limit is a measured ceiling.
 * @provenance design
 */
const LEARNED_LIMIT_BUDGET_SHARE = 0.9;

/**
 * Learned live context windows.
 *
 * Keyed by model, not one process-wide number: the runtime process outlives
 * model switches (the GUI daemon runs for days), so a single overflow against a
 * small-`n_ctx` server would permanently cap every later model — including a
 * freshly loaded 262k one — and Mokun would compact far too early with no
 * visible cause.
 *
 * Sticky-min per model: within one model, the smallest window the
 * provider ever reported is the honest one.
 */
interface LearnedContextLimit {
  tokens: number;
  /** Successful prompts observed since this limit was learned or re-confirmed. */
  successes: number;
  learnedAt: number;
}

const learnedContextLimitsByModel = new Map<string, LearnedContextLimit>();

/**
 * When a learned limit is dropped so the next request can re-measure the window.
 *
 * The "a bigger prompt went through" counter-proof below is correct but almost
 * unreachable on its own: `applyLearnedContextLimitToBudget` caps the budget at
 * `LEARNED_LIMIT_BUDGET_SHARE` × learned (0.9), so a prompt only EXCEEDS the limit when the local token
 * estimate undercounts by more than 11 % — and `recordTokenEstimateObservation`
 * is continuously calibrating that estimate, so the better the harness gets, the
 * more permanently a wrong `n_ctx` sticks. A llama.cpp server restarted with a
 * larger `-c` therefore never healed.
 *
 * So the limit expires on its own. The cost of being wrong is one recoverable
 * overflow — `isRecoverableProviderPayloadRejection` already owns that path and
 * re-learns the value — against a window that is corrected without a daemon
 * restart. Both conditions must hold so a quiet session cannot re-probe
 * on age alone, and a busy one cannot re-probe every few minutes.
 */
/** @provenance design */
const LEARNED_LIMIT_REPROBE_AFTER_MS = 15 * 60_000;
/** @provenance design */
const LEARNED_LIMIT_REPROBE_AFTER_SUCCESSES = 20;

/** Used when the caller has no model id — still per-key, no cross-model bleed. */
const UNKNOWN_MODEL_KEY = "";

/** Clears every learned live context limit (or one model's, once a re-read proves its server was reloaded). */
export function resetLearnedProviderContextLimit(modelId?: string): void {
  if (modelId === undefined) learnedContextLimitsByModel.clear();
  else learnedContextLimitsByModel.delete(modelId);
}

export function getLearnedProviderContextLimit(modelId = UNKNOWN_MODEL_KEY): number | undefined {
  return learnedContextLimitsByModel.get(modelId)?.tokens;
}

/**
 * Record a provider-reported context limit (e.g. llama.cpp n_ctx from an
 * overflow error). Sticky-min within the model it was observed on.
 */
export function recordProviderContextLimit(
  tokens: number,
  modelId = UNKNOWN_MODEL_KEY,
  now = Date.now()
): void {
  if (!Number.isFinite(tokens)) return;
  const floored = Math.floor(tokens);
  if (floored < 1_024) return;
  const previous = learnedContextLimitsByModel.get(modelId);
  learnedContextLimitsByModel.set(modelId, {
    tokens: previous === undefined ? floored : Math.min(previous.tokens, floored),
    // A fresh overflow re-confirms the value: restart the expiry window.
    successes: 0,
    learnedAt: now
  });
}

/**
 * A prompt LARGER than the learned limit went through — so the limit is wrong.
 *
 * Sticky-min fits an honest overflow, but needs an invalidation: one overflow
 * against a llama.cpp server started with a small `-c` would cap that model for
 * the entire daemon lifetime, and restarting the server with a bigger window
 * would change nothing, because the map keys on the model id, not the server
 * session. The counter-proof arrives
 * free with every successful request — a prompt of N tokens that the provider
 * accepted proves the window is at least N.
 *
 * Call with the provider-reported `usage.prompt_tokens` of a request that
 * actually succeeded.
 *
 * Two ways out, because the first one alone could not fire in practice — see
 * {@link LEARNED_LIMIT_REPROBE_AFTER_MS}:
 *  1. the prompt was LARGER than the learned limit — direct disproof, immediate;
 *  2. the limit has simply gone stale — drop it and let the next request measure
 *     the real window, paying at most one recoverable overflow.
 */
export function noteSuccessfulPromptTokens(
  promptTokens: number,
  modelId = UNKNOWN_MODEL_KEY,
  now = Date.now()
): void {
  if (!Number.isFinite(promptTokens) || promptTokens <= 0) return;
  const learned = learnedContextLimitsByModel.get(modelId);
  if (learned === undefined) return;
  if (Math.floor(promptTokens) > learned.tokens) {
    learnedContextLimitsByModel.delete(modelId);
    return;
  }
  learned.successes++;
  if (
    learned.successes >= LEARNED_LIMIT_REPROBE_AFTER_SUCCESSES &&
    now - learned.learnedAt >= LEARNED_LIMIT_REPROBE_AFTER_MS
  ) {
    learnedContextLimitsByModel.delete(modelId);
  }
}

/**
 * Apply a learned live n_ctx ceiling on top of settings/profile budget.
 * Capped at {@link LEARNED_LIMIT_BUDGET_SHARE} of the learned limit so the next assemble keeps headroom.
 */
export function applyLearnedContextLimitToBudget(
  budgetTokens: number,
  modelId = UNKNOWN_MODEL_KEY
): number {
  const learned = getLearnedProviderContextLimit(modelId);
  if (learned === undefined) return budgetTokens;
  const learnedBudget = Math.floor(learned * LEARNED_LIMIT_BUDGET_SHARE);
  return Math.max(1_024, Math.min(budgetTokens, learnedBudget));
}
