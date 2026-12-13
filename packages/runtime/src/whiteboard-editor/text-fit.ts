/**
 * Miro-style auto-fit for fixed-size paper (stickies, shapes): the largest
 * font size, up to the size the text started with, whose measured text fits
 * the box. Measurement is the caller's (the live field), so the result is
 * exact rather than estimated.
 */

// Smallest size auto-fit shrinks text to; below it the text overflows instead.
// @provenance design
export const MIN_FIT_FONT_SIZE = 10;

/** Largest integer size in [min, max] where `fits(size)` holds (min when none does). */
export function fitFontSize(
  max: number,
  fits: (size: number) => boolean,
  min = MIN_FIT_FONT_SIZE
): number {
  const top = Math.max(min, Math.floor(max));
  if (fits(top)) return top;
  let low = min;
  let high = top - 1;
  let best = min;
  // Text height only grows with the font size, so the first fit from the top is a binary search.
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (fits(mid)) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}
