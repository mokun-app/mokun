import { isLossNote } from "./normalization-kinds.js";
import type { FidelityReport } from "./types.js";

/** A report only when something was narrowed, dropped or lost; undefined otherwise. */
export function report(
  requested: Record<string, number>,
  delivered: Record<string, number>,
  dropped: FidelityReport["dropped"],
  normalizations: string[]
): FidelityReport | undefined {
  const narrowed = Object.entries(requested).some(
    ([key, count]) => (delivered[key] ?? count) < count
  );
  const lossy = normalizations.some(isLossNote);
  if (!narrowed && dropped.length === 0 && !lossy) return undefined;
  return { requested, delivered, dropped, normalizations: [...new Set(normalizations)] };
}
