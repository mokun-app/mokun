/**
 * Effective token budget for loaded skill bodies in the system prefix.
 *
 * `SkillSettings.tokenBudget` is an absolute ceiling; on its own it let a
 * 32k-token skill block fill half of a 64k local window before the
 * conversation started. The effective budget is the smaller of that ceiling
 * and a fraction of the live prompt window, so it scales down on small local
 * windows and stays at the ceiling on large hosted ones.
 */

import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";

/**
 * A quarter of the prompt window: loaded skill bodies are the one prefix
 * exception, and the rest must stay free for tools, history, and output
 * (16k tokens on the 64k default window).
 * @provenance design
 */
export const SKILL_INJECTION_WINDOW_FRACTION = 0.25;

export function resolveSkillInjectionTokenBudget(
  maxPromptTokens: number | undefined,
  configuredTokenBudget: number
): number {
  const window =
    maxPromptTokens !== undefined && Number.isFinite(maxPromptTokens) && maxPromptTokens > 0
      ? maxPromptTokens
      : DEFAULT_MAX_CONTEXT_TOKENS;
  return Math.min(configuredTokenBudget, Math.floor(window * SKILL_INJECTION_WINDOW_FRACTION));
}
