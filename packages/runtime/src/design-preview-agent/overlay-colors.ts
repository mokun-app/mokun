/**
 * Every colour the injected page agent paints over a preview. One module so a
 * palette change is one edit. The page functions (`page-functions.ts`,
 * `page-overlays.ts`) are serialised and may not import, so their callers pass
 * `PAGE_OVERLAY_COLORS` in. The agent paints over arbitrary user pages, so the
 * selection stays the conventional picking blue instead of following the
 * client's accent role, which would vanish on warm pages; the host clients
 * draw their own selection chrome from the palette contract.
 */

type Rgb = readonly [number, number, number];

/** The colour `rgb` at `alpha` (0..1) as a CSS string; every tint derives from one base colour. */
const withAlpha = (rgb: Rgb, alpha: number): string =>
  `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

const css = (rgb: Rgb): string => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;

/** @provenance design selection and hover blue: the convention for picking on an arbitrary user page. */
const SELECTION: Rgb = [37, 99, 235];
/** @provenance design the one orange: margin handles and the comment-pin badge. */
const ORANGE: Rgb = [234, 88, 12];
/** @provenance design padding handles. */
const PADDING_GREEN: Rgb = [22, 163, 74];
/** @provenance design handle and badge face. */
const WHITE: Rgb = [255, 255, 255];
/** @provenance design ink of handle rims and drop shadows. */
const BLACK: Rgb = [0, 0, 0];
/** @provenance design dark chip behind the live-value tooltip. */
const TOOLTIP_BG: Rgb = [24, 24, 27];

/** @provenance design alpha of the hover tint inside a picked outline. */
const HOVER_FILL_ALPHA = 0.16;
/** @provenance design alpha of the ghost (drag preview) tint. */
const GHOST_FILL_ALPHA = 0.1;
/** @provenance design alpha of a comment-pin outline around its element. */
const PIN_OUTLINE_ALPHA = 0.55;

/** @provenance design alpha of the rim around an align button. */
const HANDLE_RIM_ALPHA = 0.18;
/** @provenance design alpha of a handle's drop shadow. */
const HANDLE_SHADOW_ALPHA = 0.2;
/** @provenance design alpha of the comment-pin drop shadow. */
const PIN_SHADOW_ALPHA = 0.3;

/** The colours the serialised page functions need, passed in by their callers. */
export interface PageOverlayColors {
  selection: string;
  hoverFill: string;
  pin: string;
  pinOutline: string;
  /** Pin label ink and the ring that separates the pin from the page. */
  pinInk: string;
  pinShadow: string;
}

export const PAGE_OVERLAY_COLORS: PageOverlayColors = {
  selection: css(SELECTION),
  hoverFill: withAlpha(SELECTION, HOVER_FILL_ALPHA),
  pin: css(ORANGE),
  pinOutline: withAlpha(ORANGE, PIN_OUTLINE_ALPHA),
  pinInk: css(WHITE),
  pinShadow: withAlpha(BLACK, PIN_SHADOW_ALPHA)
};

/** Colours of the direct-edit layer (`direct-edit-paint.ts`). */
export const DIRECT_EDIT_COLORS = {
  selection: css(SELECTION),
  margin: css(ORANGE),
  padding: css(PADDING_GREEN),
  tooltip: css(TOOLTIP_BG),
  face: css(WHITE),
  rim: withAlpha(BLACK, HANDLE_RIM_ALPHA),
  shadow: withAlpha(BLACK, HANDLE_SHADOW_ALPHA),
  ghostFill: withAlpha(SELECTION, GHOST_FILL_ALPHA)
} as const;
