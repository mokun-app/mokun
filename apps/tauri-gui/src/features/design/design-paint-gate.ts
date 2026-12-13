/**
 * When a loading document may take the place of the one on screen: the same
 * rule as the Mac's `DesignPaintGate`. A finished load is not enough — a page
 * whose script still builds its body is a white rectangle — so the host asks
 * the page agent what it shows (`probePaint`) until it reports something
 * visible or written, and reveals the page anyway once the budget is spent.
 */

import {
  DESIGN_PAINT_BUDGET_MS,
  isDesignPagePainted,
  type DesignPaintReport
} from "@mokun/runtime/design-preview-agent";

export interface PaintWatch {
  /** The agent said `ready` (its replay of scroll and selection is done). */
  ready: boolean;
  /** The newest answer to a probe; null before any. */
  report: DesignPaintReport | null;
  /** Milliseconds since the load finished. */
  elapsedMs: number;
}

export function paintDecision(watch: PaintWatch): "reveal" | "wait" {
  if (watch.elapsedMs >= DESIGN_PAINT_BUDGET_MS) return "reveal";
  return watch.ready && watch.report !== null && isDesignPagePainted(watch.report)
    ? "reveal"
    : "wait";
}
