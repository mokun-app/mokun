/**
 * Characters a model reads and a person cannot see: Unicode tag characters,
 * bidi overrides, zero-width characters and runs of variation selectors. ZWJ
 * and single variation selectors stay, real emoji sequences need them.
 */

const TAG_CHARACTERS_RE = /[\u{E0000}-\u{E007F}]/gu;
const BIDI_CONTROLS_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/gu;
const ZERO_WIDTH_RE = /[\u200B\u200C\u2060\u2061-\u2064\u180E]|(?<!^)\uFEFF/gu;
const VARIATION_RUN_RE = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{2,}|[\u{E0100}-\u{E01EF}]/gu;

export interface HiddenTextReport {
  text: string;
  /** Characters removed; 0 when the text was clean. */
  removed: number;
}

function strip(text: string, re: RegExp): { text: string; removed: number } {
  let removed = 0;
  const cleaned = text.replace(re, (match) => {
    removed += [...match].length;
    return "";
  });
  return { text: cleaned, removed };
}

export function stripHiddenText(text: string): HiddenTextReport {
  if (!text) return { text, removed: 0 };
  let removed = 0;
  let current = text;
  for (const re of [TAG_CHARACTERS_RE, BIDI_CONTROLS_RE, ZERO_WIDTH_RE, VARIATION_RUN_RE]) {
    const result = strip(current, re);
    current = result.text;
    removed += result.removed;
  }
  return { text: current, removed };
}
