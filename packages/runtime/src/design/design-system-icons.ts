import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

/**
 * The icon set of a design system: `icons.json` at the root of its files, one
 * entry per distinct icon file. Written by an importer
 * (`design-system-office-icons.ts` for a PowerPoint template), read here for
 * the project notice — a system has an icon set exactly when this file lists
 * one. Beside it the importer may leave contact sheets (`icons-1.png`,
 * `icons-2.png`, …): pictures of the icons with their names, which the reader
 * finds by name, so `icons.json` stays a plain list.
 */

export const ICONS_FILE = "icons.json";

/** The contact sheet number `n` (1-based), at the root of the system's files. */
export const iconSheetFile = (n: number): string => `icons-${n}.png`;
const ICON_SHEET_FILE = /^icons-([1-9]\d*)\.png$/;

/**
 * An icon is at most this fraction of a slide's shorter side (about 2.9 cm on
 * a widescreen slide): glyphs sit beside text, while logos, diagrams and
 * illustrations are larger. The importer picks the set by it, a page check
 * tells an icon from other artwork by it.
 * @provenance design
 */
export const ICON_MAX_SIDE_FRACTION = 0.15;

export interface IconEntry {
  /** The identifier (a CSS-style slug); the file is `<name>.svg` in the icons folder. */
  name: string;
  /** Path relative to the system's files folder. */
  file: string;
  /** The name as the source spelled it, when it differs from `name`. */
  label?: string;
  /** Other names the source gave the same drawing. */
  aliases: string[];
  /** Drawn in one color: `currentColor`, tinted by the page's `color`. */
  monochrome: boolean;
  /** `#RRGGBB` the source painted a monochrome icon in (the most used one). */
  color?: string;
  /** Every color the source painted it in, most used first — only when more than one. */
  colors?: string[];
  /** The color token whose value is `color`. */
  colorToken?: string;
  /** Placements in the source. */
  uses: number;
  /** Where the source placed it (`layout-03`, `slide-12`), bounded. */
  parts: string[];
}

export interface DesignSystemIcons {
  count: number;
  /** `icons.json`, relative to the files folder. */
  file: string;
  /** The icon files, relative to the files folder. */
  files: string[];
  /** The contact sheets present, in order, relative to the files folder; absent when there are none. */
  sheets?: string[];
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

/** The entries of a parsed `icons.json` that name a file inside the system, in file order. */
export function parseIconIndex(raw: unknown): IconEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): IconEntry[] => {
    const entry = asRecord(item);
    const { name, file } = entry ?? {};
    if (typeof name !== "string" || typeof file !== "string") return [];
    if (!file || path.posix.isAbsolute(file) || file.split("/").includes("..")) return [];
    return [
      {
        name,
        file,
        ...(typeof entry?.label === "string" ? { label: entry.label } : {}),
        aliases: strings(entry?.aliases),
        monochrome: entry?.monochrome === true,
        ...(typeof entry?.color === "string" ? { color: entry.color } : {}),
        ...(strings(entry?.colors).length > 1 ? { colors: strings(entry?.colors) } : {}),
        ...(typeof entry?.colorToken === "string" ? { colorToken: entry.colorToken } : {}),
        uses: typeof entry?.uses === "number" ? entry.uses : 0,
        parts: strings(entry?.parts)
      }
    ];
  });
}

/** The entries of a design system's `icons.json`; empty when it has none or the file is unreadable. */
export function readIconIndex(filesDir: string): IconEntry[] {
  const file = path.join(filesDir, ICONS_FILE);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return [];
  try {
    return parseIconIndex(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    noteSuppressedError("design-system-icons.design-system-icons.read", error, "probe");
    return [];
  }
}

/** The contact sheets in a design system's files folder, in sheet order. */
export function readIconSheets(filesDir: string): string[] {
  try {
    return readdirSync(filesDir)
      .flatMap((name) => {
        const n = ICON_SHEET_FILE.exec(name)?.[1];
        return n ? [{ name, n: Number(n) }] : [];
      })
      .sort((a, b) => a.n - b.n)
      .map((sheet) => sheet.name);
  } catch (error) {
    noteSuppressedError("design-system-icons.design-system-icons.sheets", error, "probe");
    return [];
  }
}

/** The icon set in a design system's files folder, or null when it has none. */
export function readDesignSystemIcons(filesDir: string): DesignSystemIcons | null {
  const entries = readIconIndex(filesDir);
  if (entries.length === 0) return null;
  const sheets = readIconSheets(filesDir);
  return {
    count: entries.length,
    file: ICONS_FILE,
    files: entries.map((entry) => entry.file),
    ...(sheets.length > 0 ? { sheets } : {})
  };
}
