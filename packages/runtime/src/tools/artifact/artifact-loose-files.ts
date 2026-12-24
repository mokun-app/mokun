import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { isLocalReference, pageReferences, resolveReference } from "../page-references.js";

const MAX_FILE_BYTES = 25 * 1024 * 1024; // @provenance cap
const MAX_TOTAL_BYTES = 200 * 1024 * 1024; // @provenance cap
const MAX_FILES = 500; // @provenance cap

/** Real path of an existing regular file inside `root`, no hidden segment, within the size cap. */
function admissibleFile(candidate: string, root: string): { real: string; size: number } | null {
  if (!existsSync(candidate)) return null;
  const real = realpathSync(candidate);
  const rel = path.relative(root, real);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  if (rel.split(path.sep).some((segment) => segment.startsWith("."))) return null;
  const stat = statSync(real);
  return stat.isFile() && stat.size <= MAX_FILE_BYTES ? { real, size: stat.size } : null;
}

/**
 * A page that sits directly in a chat area (`artifacts/page.html`) and the
 * local files it references (scripts, styles, images, fonts, and what those
 * stylesheets load). References leaving `root`, hidden entries and oversized
 * files are left out.
 *
 * Returns the page and its transitive local files (absolute real paths), the page first.
 */
export function looseArtifactFiles(pageAbs: string, root: string): string[] {
  const realRoot = realpathSync(root);
  const page = admissibleFile(pageAbs, realRoot);
  if (!page) return [];
  const files = [page.real];
  const seen = new Set(files);
  let total = page.size;
  for (let next = 0; next < files.length && files.length < MAX_FILES; next += 1) {
    const current = files[next] as string;
    const ext = path.extname(current).toLowerCase();
    if (![".html", ".htm", ".css", ".svg"].includes(ext)) continue;
    const text = readFileSync(current, "utf8");
    for (const { ref } of pageReferences(text, { css: ext === ".css" })) {
      if (files.length >= MAX_FILES) break;
      if (!isLocalReference(ref)) continue;
      const file = admissibleFile(resolveReference(ref, path.dirname(current)), realRoot);
      if (!file || seen.has(file.real) || total + file.size > MAX_TOTAL_BYTES) continue;
      seen.add(file.real);
      files.push(file.real);
      total += file.size;
    }
  }
  return files;
}
