/**
 * Where the selection bar sits: above the picked element, flipped below when there is no room above,
 * always inside the drawn page. Pure; the bar's own size is measured by the component.
 */

/**
 * Space between the bar and the element, and the least the bar keeps from the page edge.
 * @provenance design
 */
export const SELECT_BAR_GAP = 8;

export interface SelectBarPlacement {
  /** The element's box in the page's own viewport (CSS px). */
  rect: { x: number; y: number; width: number; height: number };
  /** The page viewport the rect was measured in. */
  viewport: { width: number; height: number };
  /** Where the page is drawn in the overlay layer. */
  fitted: { left: number; top: number; width: number; height: number };
}

export interface SelectBarPosition {
  left: number;
  top: number;
  /** Which side of the element the bar landed on. */
  side: "above" | "below";
}

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(value, Math.max(low, high)));

export function selectBarPosition(
  input: SelectBarPlacement & { bar: { width: number; height: number } }
): SelectBarPosition {
  const { rect, viewport, fitted, bar } = input;
  const scale = viewport.width > 0 ? fitted.width / viewport.width : 1;
  const left = fitted.left + rect.x * scale;
  const top = fitted.top + rect.y * scale;
  const bottom = top + rect.height * scale;
  const floor = fitted.top + SELECT_BAR_GAP;
  const ceiling = fitted.top + fitted.height - SELECT_BAR_GAP - bar.height;
  const above = top - SELECT_BAR_GAP - bar.height;
  const side = above >= floor ? "above" : "below";
  return {
    left: clamp(
      left,
      fitted.left + SELECT_BAR_GAP,
      fitted.left + fitted.width - SELECT_BAR_GAP - bar.width
    ),
    top: clamp(side === "above" ? above : bottom + SELECT_BAR_GAP, floor, ceiling),
    side
  };
}
