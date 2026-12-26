/**
 * What a project's `design-system/` folder holds: its stylesheets, the listing
 * of its other files and the token names of its theme.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import type { DesignThemeNames, ProjectDesignSystemTheme } from "./design-system-theme-types.js";

export interface ProjectDesignSystemFiles {
  /** Font files with the family their stylesheet declares (when it does). */
  fonts: Array<{ file: string; family?: string }>;
  /** Logos, marks, illustrations and other images. */
  images: string[];
  /** Guidelines and reference pages (`README.md`, component docs and previews). */
  docs: string[];
  /** Stylesheets below the top level (component bundles). */
  styles: string[];
  /** Files left out of the listing because it is bounded. */
  more: number;
}

export interface ProjectDesignSystemTokens {
  names: DesignThemeNames;
  /** First family of each font role's stack (`Inter`). */
  families: Partial<Record<"body" | "display" | "mono", string>>;
  /** Selectors of the alternate theme blocks (dark variants), as the stylesheet writes them. */
  themeSelectors: string[];
  /** Where the names come from, relative to the project root. */
  source: string;
}

const FONT_FILE = /\.(?:woff2?|ttf|otf)$/i;
const IMAGE_FILE = /\.(?:svg|png|jpe?g|webp|gif|avif)$/i;
const DOC_FILE = /\.(?:md|html?)$/i;
/**
 * Listing bound (a system folder with thousands of icons stays a few lines).
 * @provenance cap
 */
const MAX_LISTED_FILES = 60;
const MAX_WALKED_ENTRIES = 2_000; // @provenance cap

/** Files under `filesDir` (relative, `/`-separated), breadth-first, hidden entries skipped. */
function walkFiles(filesDir: string): string[] {
  const out: string[] = [];
  let level: string[] = [""];
  let walked = 0;
  for (let depth = 0; depth < 6 && level.length > 0 && walked < MAX_WALKED_ENTRIES; depth += 1) {
    const next: string[] = [];
    for (const rel of level) {
      let entries: import("node:fs").Dirent[];
      try {
        entries = readdirSync(path.join(filesDir, rel), { withFileTypes: true });
      } catch (error) {
        noteSuppressedError(
          "project-design-system-files.project-design-system.walk",
          error,
          "probe"
        );
        continue;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        walked += 1;
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const child = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) next.push(child);
        else if (entry.isFile()) out.push(child);
      }
    }
    level = next;
  }
  return out;
}

export function listFiles(
  filesDir: string,
  stylesheets: readonly string[],
  fontFamilyOf: Map<string, string>,
  /** Files a notice line of their own already covers (layout pictures, the icon set, component snippets and pictures). */
  covered: ReadonlySet<string>
): ProjectDesignSystemFiles {
  const all = walkFiles(filesDir).filter(
    (file) => !stylesheets.includes(file) && !covered.has(file)
  );
  const fonts = all.filter((file) => FONT_FILE.test(file));
  const images = all.filter((file) => IMAGE_FILE.test(file));
  const docs = all.filter((file) => DOC_FILE.test(file));
  const styles = all.filter((file) => /\.css$/i.test(file));
  // Fonts first (every one), then images, then docs, within the bound.
  let room = MAX_LISTED_FILES - fonts.length;
  const keep = (files: string[]): string[] => {
    const kept = files.slice(0, Math.max(0, room));
    room -= kept.length;
    return kept;
  };
  const listedImages = keep(images);
  const listedDocs = keep(docs);
  return {
    fonts: fonts.map((file) => {
      const family = fontFamilyOf.get(file);
      return family ? { file, family } : { file };
    }),
    images: listedImages,
    docs: listedDocs,
    styles,
    more: images.length - listedImages.length + (docs.length - listedDocs.length)
  };
}

const firstFamily = (stack: string | undefined): string | undefined =>
  stack
    ?.split(",")[0]
    ?.trim()
    .replace(/^(['"])(.*)\1$/, "$2") || undefined;

export function tokensOf(theme: ProjectDesignSystemTheme | null): {
  tokens: ProjectDesignSystemTokens | undefined;
  fontFamilyOf: Map<string, string>;
} {
  const fontFamilyOf = new Map<string, string>();
  if (!theme?.names) return { tokens: undefined, fontFamilyOf };
  const sourceDir = theme.source.includes("/") ? path.posix.dirname(theme.source) : "";
  for (const face of theme.fontFaces ?? []) {
    const file = path.posix.normalize(path.posix.join(sourceDir, face.src));
    if (file.startsWith(`${PROJECT_DESIGN_SYSTEM_DIR}/`)) {
      fontFamilyOf.set(file.slice(PROJECT_DESIGN_SYSTEM_DIR.length + 1), face.family);
    }
  }
  const families: ProjectDesignSystemTokens["families"] = {};
  for (const role of ["display", "body", "mono"] as const) {
    const family = firstFamily(theme.fonts[role]);
    if (family) families[role] = family;
  }
  return {
    tokens: {
      names: theme.names,
      families,
      themeSelectors: theme.themeSelectors ?? [],
      source: theme.source
    },
    fontFamilyOf
  };
}

/** Top-level `.css` files of a design-system folder, `tokens.css` first (the one a page links). */
export function topLevelStylesheets(filesDir: string): string[] {
  try {
    return readdirSync(filesDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.css$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort(
        (a, b) => Number(b === "tokens.css") - Number(a === "tokens.css") || a.localeCompare(b)
      );
  } catch (error) {
    noteSuppressedError(
      "project-design-system-files.project-design-system.stylesheets",
      error,
      "probe"
    );
    return [];
  }
}
