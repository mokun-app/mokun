/**
 * The runtime writes display text about runtime data itself (`display-catalog`,
 * rendered in the client's language), so a client catalog holds only the
 * client's own chrome. A runtime sentence that is also a value of a client
 * catalog is a copy that can drift. Today's copies are named in
 * `l10n-runtime-copies.allow.json`, which only shrinks.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, catalogStrings, glossaryLocales } from "./l10n-catalog-strings.mjs";

const DISPLAY_CATALOG_DIR = "packages/runtime/src/display-catalog/";
export const ALLOWLIST_FILE = "scripts/release/l10n-runtime-copies.allow.json";

/**
 * Shortest text that counts as a sentence, in Latin-character equivalents
 * (`latinEquivalentLength`), so one number holds across scripts.
 * @provenance measured — of 1325 exact runtime/client matches, 1125 are shorter
 * (mostly single words and two-word labels); 18 is the length of the shortest
 * translation of a copied title (the zh-Hans speech terms title, six Han
 * characters).
 */
export const MIN_SENTENCE_LATIN_EQUIVALENTS = 18;

/**
 * Fewest ICU words of a sentence: a long compound noun (a katakana "design
 * system") is a common word however long it measures.
 * @provenance measured — 1119 of those 1325 matches have one or two words, which
 * are terms and labels.
 */
export const MIN_SENTENCE_WORDS = 3;

export function normalizeText(text) {
  return text.normalize("NFC").split(/\s+/u).filter(Boolean).join(" ");
}

/** `segmentation` is the runtime's `utils/text-segmentation.ts`. */
export function isSentence(text, segmentation) {
  return (
    segmentation.latinEquivalentLength(text) >= MIN_SENTENCE_LATIN_EQUIVALENTS &&
    segmentation.segmentWords(text).length >= MIN_SENTENCE_WORDS
  );
}

/**
 * Client values that equal a runtime sentence of the same language, one per
 * `(surface, language, text)`. `entries` are `{ language, surface, where, text }`;
 * the runtime's own have the surface `runtime`.
 */
export function findCopies(entries, segmentation) {
  const runtime = new Set();
  for (const entry of entries) {
    if (entry.surface !== "runtime") continue;
    const text = normalizeText(entry.text);
    if (isSentence(text, segmentation)) runtime.add(`${entry.language}\n${text}`);
  }
  const copies = new Map();
  for (const { language, surface, where, text: raw } of entries) {
    if (surface === "runtime") continue;
    const text = normalizeText(raw);
    const key = `${language}\n${text}`;
    if (runtime.has(key)) copies.set(`${surface}\n${key}`, { surface, language, text, where });
  }
  return [...copies.values()];
}

/** `allowlist` rows are `{ language, text, surfaces, reason }`. */
export function compareWithAllowlist(copies, allowlist) {
  const allowed = new Map();
  for (const row of allowlist) {
    for (const surface of row.surfaces) {
      allowed.set(`${surface}\n${row.language}\n${row.text}`, {
        surface,
        language: row.language,
        text: row.text
      });
    }
  }
  const seen = new Set(copies.map((c) => `${c.surface}\n${c.language}\n${c.text}`));
  return {
    added: copies.filter((c) => !allowed.has(`${c.surface}\n${c.language}\n${c.text}`)),
    stale: [...allowed].filter(([key]) => !seen.has(key)).map(([, row]) => row)
  };
}

/** Which app a catalog entry belongs to. */
function surfaceOf({ surface, where }) {
  if (surface !== "apple") return surface;
  if (where.startsWith("packages/swift-gui/")) return "mac";
  if (where.startsWith("packages/MokunGUIKit/")) return "kit";
  return where.startsWith("packages/ios-gui/MokunShare/") ? "share" : "companion";
}

/** Every display-catalog and client string of every language. */
export function repositoryEntries(root = REPO_ROOT) {
  return ["en", ...glossaryLocales(root)].flatMap((language) =>
    catalogStrings(language, root)
      .filter((e) => e.surface !== "runtime" || e.where.startsWith(DISPLAY_CATALOG_DIR))
      .map((e) => ({ language, surface: surfaceOf(e), where: e.where, text: e.text }))
  );
}

export function readAllowlist(root = REPO_ROOT) {
  return JSON.parse(readFileSync(path.join(root, ALLOWLIST_FILE), "utf8"));
}
