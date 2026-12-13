/**
 * How much of the scope control the filter row can afford (pure). The kind
 * tabs never shrink, so the control gives way: every segment labeled, only the
 * selected one labeled, or every segment icon-only — the first form whose
 * measured width fits beside the tabs.
 */

export type ScopeFit = "full" | "selected" | "icons";

export interface ScopeFitWidths {
  /** Content width of the row (px). */
  available: number;
  /** Width of the kind tabs; 0 where they are hidden. */
  tabs: number;
  /** Gap between tabs and control (px). */
  gap: number;
  /** The control's natural width in each form (px). */
  full: number;
  selected: number;
  icons: number;
}

export function chooseScopeFit(widths: ScopeFitWidths): ScopeFit {
  const room = widths.available - widths.tabs - (widths.tabs > 0 ? widths.gap : 0);
  if (widths.full <= room) return "full";
  if (widths.selected <= room) return "selected";
  return "icons";
}
