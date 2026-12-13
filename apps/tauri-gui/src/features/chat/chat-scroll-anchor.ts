/**
 * Scroll-anchor policy for the chat timeline.
 *
 * The transcript sticks to the bottom while new content streams, unless the
 * user scrolled up — then their position is preserved and a "jump to latest"
 * affordance appears. Reference: `ChatViewScrollHelpers.swift` and the clip
 * probe (`ChatClipVisibilityProbe.swift`); DOM scroll metrics replace clip
 * geometry here. View-local state only — the stores never hold scroll facts.
 */

/** Distance from the bottom (px) inside which the timeline counts as pinned. */
export const SCROLL_PIN_THRESHOLD_PX = 48;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function isNearBottom(metrics: ScrollMetrics, threshold = SCROLL_PIN_THRESHOLD_PX): boolean {
  const distance = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distance <= threshold;
}

/** Bottom offset to restore when jumping to latest. */
export function bottomScrollTop(metrics: ScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.clientHeight);
}

/**
 * Scroll offset that keeps the reading row in place after older rows were
 * prepended (`null`: leave the offset alone). An absolute target, not an
 * increment: an engine that anchors natively has already landed on it, so
 * writing it again is a no-op instead of a double shift. The pinned tail
 * re-pins itself and is never moved here.
 */
export function prependScrollAdjustment(
  prevHeight: number,
  nextHeight: number,
  prevTop: number,
  pinned: boolean
): number | null {
  const grown = nextHeight - prevHeight;
  if (pinned || grown <= 0) return null;
  return prevTop + grown;
}

/** True when the rows that were first before an update now sit behind newly prepended ones. */
export function rowsWerePrepended(
  prevFirstId: string | null,
  rows: ReadonlyArray<{ id: string }>
): boolean {
  if (prevFirstId === null || rows[0]?.id === prevFirstId) return false;
  return rows.some((row) => row.id === prevFirstId);
}

/**
 * A glide over rows that were never rendered (off-screen rows keep an
 * estimated height) would end short once they size themselves; only a
 * target within one viewport of the current position may animate.
 */
export function jumpScrollBehavior(
  distance: number,
  clientHeight: number,
  reducedMotion: boolean
): "auto" | "smooth" {
  return reducedMotion || Math.abs(distance) > clientHeight ? "auto" : "smooth";
}
