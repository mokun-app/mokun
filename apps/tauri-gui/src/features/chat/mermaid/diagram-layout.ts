/**
 * Pure sizing policy for chat diagrams. A diagram's natural size is its
 * viewBox; the SVG is always given real layout width/height (never a
 * transform), so scroll extents stay true. Inline it never upscales and never
 * drops below a legibility floor — wider diagrams pan sideways instead.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Label size the theme gives every diagram (`diagramTheme` `fontSize`). @provenance design */
export const DIAGRAM_FONT_PX = 14;
/** Smallest label size a diagram may be shown at inline. @provenance design */
export const MIN_LABEL_PX = 12;
/** Scale at which a diagram's labels are still `MIN_LABEL_PX`. */
export const INLINE_SCALE_FLOOR = MIN_LABEL_PX / DIAGRAM_FONT_PX;
/**
 * A block never grows past this share of the visible chat viewport.
 * @provenance design
 */
export const INLINE_HEIGHT_SHARE = 0.7;
/** @provenance design — a 2000 px diagram stays a 400 px overview. */
export const VIEWER_ZOOM_MIN = 0.2;
/** @provenance design — 14 px labels reach ~84 px for inspecting a glyph or an arrow head. */
export const VIEWER_ZOOM_MAX = 6;
/** The viewer opens fitted but never blows a small diagram up past this. */
export const VIEWER_FIT_MAX = 2;
/**
 * One +/- press.
 * @provenance design
 */
export const VIEWER_ZOOM_STEP = 1.25;

export interface InlineScale {
  scale: number;
  /** The floor kicked in: the block pans horizontally. */
  pans: boolean;
}

/** `availableWidth` null = not measured yet: show at natural size. */
export function inlineScale(naturalWidth: number, availableWidth: number | null): InlineScale {
  if (availableWidth === null || availableWidth <= 0 || naturalWidth <= 0) {
    return { scale: 1, pans: false };
  }
  const fitted = Math.min(1, availableWidth / naturalWidth);
  return fitted < INLINE_SCALE_FLOOR
    ? { scale: INLINE_SCALE_FLOOR, pans: true }
    : { scale: fitted, pans: false };
}

/** Height cap of an inline block from the live chat viewport; null = unknown. */
export function inlineHeightCap(viewportHeight: number | null): number | null {
  if (viewportHeight === null || viewportHeight <= 0) return null;
  return Math.floor(viewportHeight * INLINE_HEIGHT_SHARE);
}

export interface InlineHeight {
  height: number;
  /** The diagram is taller than the cap, so "Show all" / "Show less" applies. */
  clippable: boolean;
  clipped: boolean;
}

export function inlineHeight(
  fullHeight: number,
  cap: number | null,
  expanded: boolean
): InlineHeight {
  const clippable = cap !== null && fullHeight > cap;
  const clipped = clippable && !expanded;
  return { height: clipped && cap !== null ? cap : fullHeight, clippable, clipped };
}

export function viewerFitScale(natural: Size, available: Size): number {
  if (natural.width <= 0 || natural.height <= 0 || available.width <= 0 || available.height <= 0) {
    return 1;
  }
  return Math.min(
    available.width / natural.width,
    available.height / natural.height,
    VIEWER_FIT_MAX
  );
}

export function clampZoom(scale: number): number {
  return Math.min(VIEWER_ZOOM_MAX, Math.max(VIEWER_ZOOM_MIN, scale));
}

/**
 * Zoom factor of one wheel event with Ctrl/Cmd held (a trackpad pinch arrives
 * as ctrl+wheel with small deltas; a mouse wheel notch is ~100). The delta is
 * clamped so a notch zooms by about a fifth, not by an order of magnitude.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaY;
  return Math.exp(-Math.max(-25, Math.min(25, pixels)) * 0.01);
}

/** Where a content edge sits in the viewport: centred, but never inside the inset. */
function contentOffset(viewport: number, content: number, inset: number): number {
  return Math.max(inset, (viewport - content) / 2);
}

export interface ZoomAnchor {
  scroll: Point;
  /** Cursor inside the viewport (the point that must not move). */
  cursor: Point;
  viewport: Size;
  /** Diagram at scale 1. */
  natural: Size;
  inset: number;
  from: number;
  to: number;
}

/** Scroll position that keeps the content point under the cursor fixed across a zoom. */
export function zoomAnchoredScroll(anchor: ZoomAnchor): Point {
  const { scroll, cursor, viewport, natural, inset, from, to } = anchor;
  const axis = (s: number, c: number, v: number, n: number): number => {
    const point = (s + c - contentOffset(v, n * from, inset)) / from;
    return point * to + contentOffset(v, n * to, inset) - c;
  };
  return {
    x: axis(scroll.x, cursor.x, viewport.width, natural.width),
    y: axis(scroll.y, cursor.y, viewport.height, natural.height)
  };
}

export interface EdgeFades {
  start: boolean;
  end: boolean;
}

/** Which sides of a sideways-panning block hide content (distance from the start edge). */
export function edgeFades(scrollStart: number, clientSize: number, scrollSize: number): EdgeFades {
  const slack = 1;
  const maxScroll = Math.max(0, scrollSize - clientSize);
  const offset = Math.abs(scrollStart);
  return { start: offset > slack, end: maxScroll - offset > slack };
}
