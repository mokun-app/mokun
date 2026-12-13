/**
 * Phase-safe auto-merge of thin structural behavioral recipes into
 * model-supplied workspace_browser_verify args.
 *
 * Recipes are DOM/shell/form structure only — never genre physics (canvas
 * games, pixel drawn-content, keyboard movement). Explicit model asserts win.
 *
 * Rules (one plane — do not re-patch per tool call site):
 * 1. Merge only when the call is shallow (missing interaction path, or
 *    missing evaluates). Never merge solely because keyboard is empty when
 *    clicks + evaluate are already present.
 * 2. Recipe load-phase asserts join top-level evaluate; post-interaction
 *    asserts join postClickEvaluate — never promote the latter into load.
 * 3. Return transparency metadata so local models see what was injected.
 */

import type { BehavioralVerifyRecipe } from "./behavioral-verify-recipes.js";
import { dedupeEvaluateByExpression } from "./behavioral-verify-phase.js";
import type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyKeyboardAction
} from "../tools/browser-verify-runner.js";

export interface BehavioralVerifyMergeInput {
  evaluate: BrowserVerifyEvaluate[];
  clicks: BrowserVerifyClick[];
  keyboard: BrowserVerifyKeyboardAction[];
  postClickEvaluate: BrowserVerifyEvaluate[];
}

export interface MergedAssertMeta {
  phase: "load" | "post_interaction";
  label?: string;
  expression: string;
  source: "recipe";
}

export interface BehavioralVerifyMergeResult extends BehavioralVerifyMergeInput {
  merged: boolean;
  waitAfterLoadMs?: number;
  /** Recipe asserts that were appended (for tool-result transparency). */
  autoMergedAsserts: MergedAssertMeta[];
  /** Recipe clicks/keys appended. */
  autoMergedInteractions: string[];
}

/**
 * True when the model call is missing an interaction path or missing any
 * evaluate surface — the historic "shallow call" case for local models.
 * Explicit clicks+evaluate without keyboard is NOT shallow.
 */
export function shouldMergeBehavioralRecipe(input: BehavioralVerifyMergeInput): boolean {
  const hasClicks = input.clicks.length > 0;
  const hasKeyboard = input.keyboard.length > 0;
  const hasEvaluate = input.evaluate.length > 0 || input.postClickEvaluate.length > 0;
  const hasInteraction = hasClicks || hasKeyboard;

  if (!hasInteraction && !hasEvaluate) return true;
  if (!hasInteraction && hasEvaluate) return true;
  if (hasInteraction && !hasEvaluate) return true;
  return false;
}

function describeClick(click: BrowserVerifyClick): string {
  return `click:${click.selector}${click.description ? ` (${click.description})` : ""}`;
}

/**
 * Merge a sniffed recipe into the caller's args with phase ownership preserved.
 */
export function mergeBehavioralVerifyRecipe(
  input: BehavioralVerifyMergeInput,
  recipe: BehavioralVerifyRecipe
): BehavioralVerifyMergeResult {
  const autoMergedAsserts: MergedAssertMeta[] = [];
  const autoMergedInteractions: string[] = [];

  // Phase is where the recipe put the check: evaluate = load,
  // postClickEvaluate = after the primary interaction.
  const recipePost = recipe.postClickEvaluate ?? [];

  const evalExprs = new Set(input.evaluate.map((item) => item.expression));
  const postExprs = new Set(input.postClickEvaluate.map((item) => item.expression));

  const mergedEval = [...input.evaluate];
  for (const item of recipe.evaluate) {
    if (evalExprs.has(item.expression) || postExprs.has(item.expression)) continue;
    mergedEval.push(item);
    evalExprs.add(item.expression);
    autoMergedAsserts.push({
      phase: "load",
      ...(item.label ? { label: item.label } : {}),
      expression: item.expression,
      source: "recipe"
    });
  }

  const mergedPost = [...input.postClickEvaluate];
  for (const item of recipePost) {
    if (postExprs.has(item.expression) || evalExprs.has(item.expression)) continue;
    mergedPost.push(item);
    postExprs.add(item.expression);
    autoMergedAsserts.push({
      phase: "post_interaction",
      ...(item.label ? { label: item.label } : {}),
      expression: item.expression,
      source: "recipe"
    });
  }

  const clickSelectors = new Set(input.clicks.map((item) => item.selector));
  const mergedClicks = [...input.clicks];
  for (const item of recipe.clicks) {
    if (clickSelectors.has(item.selector)) continue;
    mergedClicks.push(item);
    clickSelectors.add(item.selector);
    autoMergedInteractions.push(describeClick(item));
  }

  // Recipes never inject keyboard — genre physics stays model/contract-owned.
  // Preserve caller-supplied keyboard as-is.
  const merged = autoMergedAsserts.length > 0 || autoMergedInteractions.length > 0;

  return {
    evaluate: dedupeEvaluateByExpression(mergedEval),
    clicks: mergedClicks,
    keyboard: input.keyboard,
    postClickEvaluate: dedupeEvaluateByExpression(mergedPost),
    merged,
    ...(recipe.waitAfterLoadMs !== undefined ? { waitAfterLoadMs: recipe.waitAfterLoadMs } : {}),
    autoMergedAsserts,
    autoMergedInteractions
  };
}
