import { readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { cssQuoted } from "./design-system-tokens.js";

/**
 * The bundled half of the design-system font owner (`design-system-fonts.ts`):
 * the openly licensed fonts the design pack ships under `<pack>/fonts/`
 * (`index.json`: `{ file, family, style, weight }` per file). A family the pack
 * has is copied byte for byte and declared with the family name, style and
 * weight the index states, so it needs no network. Fail open: no pack, a
 * missing or invalid index or an unreadable file leaves the family to the
 * download path.
 */

export interface BundledFamily {
  /** The family as the index spells it. */
  family: string;
  /** `@font-face` rules with `url("fonts/<file>")`. */
  css: string;
  files: Array<{ name: string; bytes: Buffer }>;
}

interface IndexEntry {
  file: string;
  family: string;
  style: string;
  weight: string;
}

const FORMATS: Readonly<Record<string, string>> = {
  woff: "woff",
  woff2: "woff2",
  ttf: "truetype",
  otf: "opentype"
};

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

function indexEntry(raw: unknown): IndexEntry | null {
  if (!isRecord(raw)) return null;
  const { file, family, style, weight } = raw;
  if (typeof file !== "string" || typeof family !== "string" || !family.trim()) return null;
  // A bare file name: the copy must stay inside the project's fonts folder.
  if (file !== path.basename(file) || !/\.(woff2?|ttf|otf)$/i.test(file)) return null;
  if (style !== "normal" && style !== "italic" && style !== "oblique") return null;
  const range = typeof weight === "number" ? String(weight) : weight;
  if (typeof range !== "string" || !/^\d{1,4}( \d{1,4})?$/.test(range)) return null;
  return { file, family: family.trim(), style, weight: range };
}

function readIndex(fontsDir: string): IndexEntry[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(path.join(fontsDir, "index.json"), "utf8"));
    if (!Array.isArray(raw)) throw new Error("index.json is not an array");
    return raw.flatMap((entry) => indexEntry(entry) ?? []);
  } catch (error) {
    noteSuppressedError("design-system-bundled-fonts.bundled-index", error, "best-effort");
    return [];
  }
}

function faceCss(entry: IndexEntry): string {
  const format = FORMATS[path.extname(entry.file).slice(1).toLowerCase()];
  return [
    "@font-face {",
    `  font-family: ${cssQuoted(entry.family)};`,
    `  font-style: ${entry.style};`,
    `  font-weight: ${entry.weight};`,
    "  font-display: swap;",
    `  src: url("fonts/${entry.file}") format("${format}");`,
    "}"
  ].join("\n");
}

/**
 * Every file of `family` that the pack ships, with the rules declaring them;
 * null when the pack has none of it or a listed file cannot be read.
 */
export function bundledFontFamily(
  family: string,
  packDir: string | null = resolveDesignPackDir()
): BundledFamily | null {
  if (!packDir) return null;
  const fontsDir = path.join(packDir, "fonts");
  const entries = readIndex(fontsDir).filter((entry) => sameName(entry.family, family));
  if (entries.length === 0) return null;
  try {
    return {
      family: entries[0]!.family,
      css: entries.map(faceCss).join("\n"),
      files: entries.map((entry) => ({
        name: entry.file,
        bytes: readFileSync(path.join(fontsDir, entry.file))
      }))
    };
  } catch (error) {
    noteSuppressedError("design-system-bundled-fonts.bundled-read", error, "best-effort");
    return null;
  }
}
