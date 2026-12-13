import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";

/**
 * The base of a three-way take-over: each HTML page of a copied unit as it was
 * when the copy was taken, kept in the copy's `.mokun/base/<page path>` beside
 * `lineage.json` (`design-unit-copy.ts` `writeUnitLineage` is the one writer
 * of a copy's lineage and of this snapshot). The lineage itself keeps only a
 * hash; without a page here a take-over falls back to a two-way comparison.
 */

const BASE_DIR = path.join(".mokun", "base");

/**
 * Largest page kept as a base; a larger one has no base (a take-over compares two-way).
 * @provenance cap
 */
const MAX_BASE_PAGE_BYTES = 2_097_152;

/**
 * Most bytes of base pages one copy keeps.
 * @provenance cap
 */
const MAX_BASE_BYTES_PER_COPY = 8_388_608;

/** A page path inside the copy: `/`-separated, never leaving the copy. */
function safeRel(rel: string): string[] | null {
  const parts = rel.split("/");
  return parts.every((part) => part && part !== "." && part !== "..") ? parts : null;
}

/** Keep each page of `pages` (the unit's HTML files: path in the copy and where it is read) as the copy's base. */
export function snapshotBasePages(
  pages: ReadonlyArray<{ rel: string; abs: string }>,
  copyRoot: string
): void {
  let kept = 0;
  for (const page of pages) {
    try {
      const size = fs.statSync(page.abs).size;
      if (size > MAX_BASE_PAGE_BYTES || kept + size > MAX_BASE_BYTES_PER_COPY) continue;
      writeBasePage(copyRoot, page.rel, fs.readFileSync(page.abs, "utf8"));
      kept += size;
    } catch (error) {
      noteSuppressedError("design-unit-base.snapshot", error, "best-effort");
    }
  }
}

/** Replace the base of the page at `rel` (a take-over refreshes it with the source it took). */
export function writeBasePage(copyRoot: string, rel: string, html: string): void {
  const parts = safeRel(rel);
  if (!parts) return;
  // Every folder down to the page's own is made link-safe, as the lineage file is.
  const dir = openHarnessOwnedDirSync(copyRoot, path.join(BASE_DIR, ...parts.slice(0, -1)));
  writeFileAtomic(path.join(dir, parts[parts.length - 1]!), html);
}

/** The base of the page at `rel`; null when the copy kept none (an older copy, a page over the caps). */
export function readBasePage(copyRoot: string, rel: string): string | null {
  const parts = safeRel(rel);
  if (!parts) return null;
  try {
    return fs.readFileSync(path.join(copyRoot, BASE_DIR, ...parts), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("design-unit-base.read", error, "probe");
    }
    return null;
  }
}
