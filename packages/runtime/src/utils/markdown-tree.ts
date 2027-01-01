/** The Markdown files of a folder of definitions (agents, commands), subfolders included. */

import { readdirSync } from "node:fs";
import path from "node:path";

/** Folder levels below the root that are read. @provenance cap */
const MAX_DEPTH = 4;

/**
 * Paths relative to `dir`, a folder's own files before those of its subfolders, each sorted by name.
 * A linked folder is not entered. Throws when `dir` itself cannot be listed.
 */
export function listMarkdownTree(dir: string): string[] {
  const out: string[] = [];
  const walk = (relative: string, depth: number): void => {
    const entries = readdirSync(path.join(dir, relative), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1
    );
    const folders = entries.filter((entry) => entry.isDirectory());
    for (const entry of entries) {
      if (!entry.isDirectory() && entry.name.endsWith(".md")) {
        out.push(path.join(relative, entry.name));
      }
    }
    if (depth >= MAX_DEPTH) return;
    for (const folder of folders) walk(path.join(relative, folder.name), depth + 1);
  };
  walk("", 0);
  return out;
}
