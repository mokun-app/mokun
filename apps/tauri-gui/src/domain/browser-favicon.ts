/**
 * A page's icon as the runtime hands it over: a small raster image inlined as
 * a `data:` URL. Anything else (a remote URL, an SVG, a script-capable type)
 * is dropped here, so a view only ever puts a vetted value into an `<img>`.
 * Without an icon a page gets a letter tile whose tint follows its host.
 */

import type { TintId } from "../ui/theme/tokens.js";

const FAVICON =
  /^data:image\/(?:png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * Longest accepted `data:` URL: the runtime's 8 KB of image as base64 plus the header.
 * @provenance contract
 */
export const MAX_FAVICON_LENGTH = 12_000;

/** The icon when it is an inline raster image of a known type; undefined otherwise. */
export function readFavicon(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= MAX_FAVICON_LENGTH && FAVICON.test(value)
    ? value
    : undefined;
}

/** The tints a letter tile may take: the categorical ones that read on both themes. */
export const LETTER_TINTS: readonly TintId[] = [
  "blue",
  "teal",
  "purple",
  "pink",
  "green",
  "orange",
  "indigo"
];

/** One tint per host, the same on every launch (FNV-1a over the host). */
export function letterTint(host: string): TintId {
  let hash = 0x811c9dc5;
  for (const char of host.toLowerCase()) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  }
  return LETTER_TINTS[hash % LETTER_TINTS.length] ?? "blue";
}

/** The first letter of a title (else of the address), upper-cased; one grapheme-safe code point. */
export function tileLetter(title: string, address: string): string {
  return Array.from(title.trim() || address)[0]?.toUpperCase() ?? "";
}
