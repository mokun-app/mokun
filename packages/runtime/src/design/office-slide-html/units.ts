/**
 * Units of the slide-to-HTML converter: DrawingML measures in EMU, points and
 * angles, and the deck stage's pixel canvas they are drawn on.
 */

/**
 * One typographic point in EMU.
 * @provenance external
 */
export const EMU_PER_PT = 12_700;
/**
 * Font sizes (`sz`), spacing (`spc`) and line spacing in points are stored in hundredths.
 * @provenance external
 */
export const HUNDREDTHS = 100;
/**
 * Angles (`rot`, `ang`, arc angles) are stored in 60000ths of a degree.
 * @provenance external
 */
export const ANGLE_UNIT = 60_000;
/**
 * Percentages and fractions (`alpha`, `lumMod`, `spcPct`, `adj`) are stored in 100000ths.
 * @provenance external
 */
export const FRACTION_UNIT = 100_000;
/**
 * Gradient stop positions (`pos`) are stored in 1000ths of a percent.
 * @provenance external
 */
export const POSITION_UNIT = 1_000;
/**
 * The deck stage's design canvas (`design-pack/parts/deck-stage.html`).
 * @provenance contract
 */
export const CANVAS = { width: 1920, height: 1080 } as const;
/**
 * A single line advances about this many font sizes in the fonts Office ships;
 * `lnSpc` percentages and `spcPct` are multiples of that advance, not of the size.
 * @provenance prior
 */
export const LINE_ADVANCE = 1.2;

/** A number as CSS prints it: two decimals at most, no `-0`, no trailing zeros. */
export function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export const pxText = (value: number): string => `${fmt(value)}px`;

/** A rectangle in canvas pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const degrees = (angle: number): number => angle / ANGLE_UNIT;
