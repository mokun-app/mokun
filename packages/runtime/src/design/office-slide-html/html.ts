import type { PartScope, RenderEnv, SlotKind } from "./env.js";

/** Escaping for the markup the converter writes. */

/**
 * Invisible format characters (zero-width space / joiners, word joiner, soft
 * hyphen, bidi controls, BOM): written as numeric references so the source
 * shows them and copies them exactly, while the browser renders the same
 * characters and every script keeps its line-break, shaping and direction
 * behaviour.
 */
const FORMAT_CHARACTER = /\p{Cf}/gu;

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(FORMAT_CHARACTER, (char) => `&#x${char.codePointAt(0)!.toString(16).toUpperCase()};`);

/** Text for a double-quoted attribute value. */
export const escapeAttr = (text: string): string => escapeHtml(text).replace(/"/g, "&quot;");

/**
 * FNV-1a, 32 bit: offset basis.
 * @provenance external
 */
const FNV_OFFSET = 2_166_136_261;
/**
 * FNV-1a, 32 bit: prime.
 * @provenance external
 */
const FNV_PRIME = 16_777_619;

/**
 * An SVG definition (`<linearGradient>`, `<marker>`) with an id taken from its
 * own markup: identical definitions get identical ids, so snippets from
 * different slides that meet on one page still agree on what `url(#id)` is.
 */
export function definition(
  prefix: string,
  build: (id: string) => string
): { id: string; markup: string } {
  let hash = FNV_OFFSET;
  for (const char of build("")) hash = Math.imul(hash ^ char.charCodeAt(0), FNV_PRIME);
  const id = `${prefix}-${(hash >>> 0).toString(36)}`;
  return { id, markup: build(id) };
}

/** A fresh numbering of slot values: one counter per kind. */
export function slotCounter(): RenderEnv["slot"] {
  const counts = new Map<SlotKind, number>();
  return (kind) => {
    const next = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, next);
    return `${kind}${next}`;
  };
}

/**
 * ` data-slot="t3"` for an element of the slide's own content (chrome is not
 * content): the short, unique anchor a copy of the snippet is edited by.
 */
export const slotAttribute = (env: RenderEnv, part: PartScope, kind: SlotKind): string =>
  part.chrome ? "" : ` data-slot="${env.slot(kind)}"`;
