/**
 * Which files of a skill-package folder go where when the folder is copied
 * into a chat. Shared by `read_skill_file … to` (the model's copy) and the
 * host's template seed (`projects/design-chat-seed.ts`), so both place a
 * template the same way.
 */

import { readdirSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { resolveRealPathInsideSkill } from "./skill-package-links.js";

/** Noise a skill package carries that never belongs in a deliverable. */
const SKIPPED_ENTRIES: ReadonlySet<string> = new Set([".git", ".DS_Store", "node_modules"]);
/** @provenance cap — files one folder copy walks; a package folder beyond it is not a template. */
const MAX_COPIED_FILES = 500;

/** Files of the package folder `folderRel`, relative to the package (`/`-separated), symlinks leaving the package skipped. */
export function skillFolderFiles(sourceDir: string, folderRel: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    const dir = resolveRealPathInsideSkill(sourceDir, rel);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_ENTRIES.has(entry.name) || out.length >= MAX_COPIED_FILES) continue;
      const child = `${rel}/${entry.name}`;
      try {
        const real = resolveRealPathInsideSkill(sourceDir, child);
        if (statSync(real).isDirectory()) walk(child);
        else out.push(child);
      } catch (error) {
        // A link that escapes the package or dangles is not copied.
        noteSuppressedError("skill-folder-copy-plan.walk", error, "probe");
      }
    }
  };
  walk(folderRel);
  return out;
}

export interface FolderCopyPair {
  /** Path inside the copied folder (`/`-separated). */
  from: string;
  /** Destination path. */
  to: string;
}

/** Page extensions a folder copy to a file name can map the entry to (`.html` for `report.html`). */
function entryExtension(to: string): string {
  return path.extname(path.basename(to)).toLowerCase();
}

/**
 * The page of a template folder that a copy to a file name renames: a top
 * level file with the target's extension — `example` or `index` first, else
 * the only one. `null`: the folder has none (it is copied as a folder);
 * several without a clear one throw.
 */
function entryPage(files: readonly string[], ext: string, folder: string): string | null {
  const top = files.filter(
    (file) => !file.includes("/") && path.extname(file).toLowerCase() === ext
  );
  if (top.length === 0) return null;
  const stem = (file: string) => path.basename(file, path.extname(file)).toLowerCase();
  const preferred = ["example", "index"].map((name) => top.find((file) => stem(file) === name));
  const found =
    preferred.find((file) => file !== undefined) ?? (top.length === 1 ? top[0] : undefined);
  if (!found) {
    throw new Error(
      `${folder} holds several ${ext} pages (${top.join(", ")}) — copy the one you want by its own path.`
    );
  }
  return found;
}

/**
 * Source/target pairs of a folder copy, `files` being the folder's files
 * relative to it. To a directory name every file keeps its place. To a file
 * name (`artifacts/report/report.html`) the entry page becomes that file and
 * the rest of the folder lands beside it; markdown is documentation for the
 * model, not part of the page, so it stays behind.
 */
export function planFolderCopy(
  files: readonly string[],
  folder: string,
  destAbs: string,
  destIsFolder: boolean
): FolderCopyPair[] {
  const ext = entryExtension(destAbs);
  const entry = ext && !destIsFolder ? entryPage(files, ext, folder) : null;
  const place = (base: string, file: string) => path.join(base, ...file.split("/"));
  if (entry === null) return files.map((file) => ({ from: file, to: place(destAbs, file) }));
  const beside = path.dirname(destAbs);
  const rest = files.filter((file) => file !== entry && path.extname(file).toLowerCase() !== ".md");
  return [
    { from: entry, to: destAbs },
    ...rest
      .map((file) => ({ from: file, to: place(beside, file) }))
      .filter((pair) => pair.to !== destAbs)
  ];
}
