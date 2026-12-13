/**
 * Evaluate-list helpers for behavioral browser verify. Phase ownership is
 * structural: a recipe's `evaluate` runs at load, its `postClickEvaluate`
 * after the primary interaction — labels are never read.
 */

import type { BrowserVerifyEvaluate } from "../tools/browser-verify-runner.js";

/** Deduplicate evaluate items by expression string. */
export function dedupeEvaluateByExpression(
  items: BrowserVerifyEvaluate[]
): BrowserVerifyEvaluate[] {
  const seen = new Set<string>();
  const out: BrowserVerifyEvaluate[] = [];
  for (const item of items) {
    if (seen.has(item.expression)) continue;
    seen.add(item.expression);
    out.push(item);
  }
  return out;
}
