/** The paint probe's wire: what a page reports about its own document and when a host reveals it. */

/** What the page reports about its own document. */
export interface DesignPaintReport {
  /** `document.readyState`. */
  state: string;
  /** Elements with a box, shown and not transparent (counted up to {@link DESIGN_PAINT_VISIBLE_CAP}). */
  visible: number;
  /** Characters of the body's rendered text. */
  text: number;
}

/** The probe stops counting visible elements here: more than a few settles it. Mirrors Mac `DesignPaintProbe.visibleCap`. @provenance design */
export const DESIGN_PAINT_VISIBLE_CAP = 3;
/** Elements the probe looks at before it gives up counting. Mirrors Mac's probe script. @provenance cap */
export const DESIGN_PAINT_SCAN_LIMIT = 2000;
/** How often a page that has not painted yet is asked again (ms). Mirrors Mac `DesignPaintProbe.pollInterval`. @provenance design */
export const DESIGN_PAINT_POLL_MS = 120;
/** A page that never shows anything (an empty one) is revealed after this long (ms). Mirrors Mac `DesignPaintProbe.budget`. @provenance design */
export const DESIGN_PAINT_BUDGET_MS = 4000;

/** Painted: loaded past `loading` and something is visible or written. */
export function isDesignPagePainted(report: DesignPaintReport): boolean {
  return report.state !== "loading" && (report.visible > 0 || report.text > 0);
}

export const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
