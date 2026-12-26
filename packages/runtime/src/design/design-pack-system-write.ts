/**
 * Copying a staged pack design system into a project: the same layout an
 * imported system has (`DESIGN.md` plus `design-system/` files), written
 * through the import's one writer.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_FILE, readDesignPackSystemMarkdown } from "./design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { writeDesignSystem } from "./design-system-import.js";

/**
 * Files a pack system's pages can use as they are: its stylesheets, token
 * file, fonts, logos and images (a project links them as `design-system/…`).
 */
const PACK_SYSTEM_FILE =
  /^(?:tokens\.json|.+\.(?:css|woff2?|ttf|otf|svg|png|jpe?g|webp|gif|avif))$/i;

/** A pack system's shippable files, keyed by path relative to its folder (no symlinks). */
function readPackSystemFiles(systemDir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (dir: string, prefix: string): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("design-pack-system-write.read-system-files", error, "probe");
      return;
    }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory() && !entry.name.startsWith(".")) walk(path.join(dir, entry.name), rel);
      else if (entry.isFile() && PACK_SYSTEM_FILE.test(entry.name)) {
        files.set(rel, readFileSync(path.join(dir, entry.name)));
      }
    }
  };
  walk(systemDir, "");
  return files;
}

/**
 * Copy a pack design system into a project root: `DESIGN.md`, and its
 * `tokens.css` (plus any font files) into `design-system/` — the layout an
 * imported system has — so pages can link the tokens instead of retyping
 * them. `overwrite` is the client's explicit "use this design system" choice
 * — it also replaces an imported system's files; creation never replaces a
 * file the user already has. Returns whether the system was written.
 */
export function writeProjectDesignSystem(
  projectRoot: string,
  id: string,
  options: { overwrite: boolean; dir?: string | null } = { overwrite: false }
): boolean {
  const target = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_FILE);
  if (!options.overwrite && existsSync(target)) return false;
  const dir = options.dir === undefined ? resolveDesignPackDir() : options.dir;
  const markdown = readDesignPackSystemMarkdown(id, dir);
  if (markdown === null || !dir) return false;
  writeDesignSystem(
    { markdown, files: readPackSystemFiles(path.join(dir, "design-systems", id)) },
    projectRoot
  );
  return true;
}
