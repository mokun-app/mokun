/**
 * The hairline of an open group, broken around the marks on it (each beat's dot): the pieces of line
 * between them, a little clear of every mark, without stubs too short to read as line.
 */

/**
 * Clear space between a mark and the line on either side of it, px.
 * @provenance design
 */
export const RAIL_MARK_GAP = 5;
/**
 * A piece of line shorter than this is left out, px.
 * @provenance design
 */
export const RAIL_SHORTEST_SEGMENT = 6;
/**
 * The px over which the line runs out below the last beat.
 * @provenance design
 */
export const RAIL_FADE_LENGTH = 16;

export interface RailMarkSpan {
  /** The mark's centre from the top of the line's column, px. */
  center: number;
  radius: number;
}

export interface RailSegment {
  top: number;
  bottom: number;
  /** The piece runs on to the column's end, below the last mark: it fades out. */
  runsOut?: true;
}

/** The pieces of line between the marks, top to bottom, over a column `height` tall. */
export function hairlineSegments(marks: readonly RailMarkSpan[], height: number): RailSegment[] {
  const pieces: RailSegment[] = [];
  let top = 0;
  for (const mark of [...marks].sort((a, b) => a.center - b.center)) {
    const bottom = mark.center - mark.radius - RAIL_MARK_GAP;
    if (bottom - top >= RAIL_SHORTEST_SEGMENT) pieces.push({ top, bottom });
    top = Math.max(top, mark.center + mark.radius + RAIL_MARK_GAP);
  }
  if (height - top >= RAIL_SHORTEST_SEGMENT) pieces.push({ top, bottom: height, runsOut: true });
  return pieces;
}

/** On the device's pixel grid, so a dot's edge stays sharp. */
export function pixelAligned(value: number, scale: number): number {
  return scale > 0 ? Math.round(value * scale) / scale : value;
}
