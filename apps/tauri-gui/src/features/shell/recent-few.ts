/**
 * The few most recently used entries a switcher popover lists before its
 * "All …" row. The active entry always shows, even when it is older than the
 * rest, so the popover never hides where the user is.
 */

/**
 * How many recent projects / folders a switcher popover lists.
 * @provenance design One short popover; the rest sit behind "All projects…" and "Open folder…".
 */
export const SWITCHER_RECENT_LIMIT = 5;

export function recentFew<T>(
  items: readonly T[],
  recency: (item: T) => number,
  isActive: (item: T) => boolean,
  limit: number = SWITCHER_RECENT_LIMIT
): T[] {
  const byRecency = [...items].sort((left, right) => recency(right) - recency(left));
  const top = byRecency.slice(0, limit);
  const active = byRecency.find(isActive);
  if (!active || top.includes(active)) return top;
  return [...top.slice(0, Math.max(limit - 1, 0)), active];
}
