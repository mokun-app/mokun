import { readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR, readDesignPackCatalog } from "./design-pack.js";
import { readDesignSystemLibraryEntry } from "./design-system-library.js";
import { topLevelStylesheets } from "./project-design-system-files.js";

/** The files of one design system as a preview page links them. */
export interface PreviewSystemFiles {
  /** The folder served as `design-system/` beside the page. */
  dir: string;
  /** The stylesheet the page links (`design-system/<sheet>`). */
  sheet: string;
  /** Its text. */
  css: string;
}

/**
 * Where a pack or library system keeps what a project's `design-system/`
 * would hold, and the stylesheet a page links from it; null for an unknown
 * system or one without a stylesheet.
 */
export function previewSystemFiles(
  id: string,
  packDir: string | null,
  libraryDir: string | null
): PreviewSystemFiles | null {
  const inPack = packDir && readDesignPackCatalog(packDir).designSystems.some((s) => s.id === id);
  const dir = inPack
    ? path.join(packDir, "design-systems", id)
    : libraryDir && readDesignSystemLibraryEntry(libraryDir, id)
      ? path.join(libraryDir, id, PROJECT_DESIGN_SYSTEM_DIR)
      : null;
  const sheet = dir ? topLevelStylesheets(dir)[0] : undefined;
  if (!dir || !sheet) return null;
  try {
    return { dir, sheet, css: readFileSync(path.join(dir, sheet), "utf8") };
  } catch (error) {
    noteSuppressedError("design-catalog-preview-system.system-stylesheet", error, "probe");
    return null;
  }
}
