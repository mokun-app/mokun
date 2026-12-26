import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** The app-wide download cache of the design-system font owner (`design-system-fonts.ts`), one folder per family. */

export interface CachedFamily {
  /** `@font-face` rules with `url("fonts/<file>")`. */
  css: string;
  files: Array<{ name: string; bytes: Buffer }>;
}

function readCache(dir: string): CachedFamily | null {
  try {
    const index = JSON.parse(readFileSync(path.join(dir, "family.json"), "utf8")) as {
      css: string;
      files: string[];
    };
    return {
      css: index.css,
      files: index.files.map((name) => ({ name, bytes: readFileSync(path.join(dir, name)) }))
    };
  } catch (error) {
    noteSuppressedError("design-system-font-cache.cache-read", error, "probe");
    return null;
  }
}

/** The cache is an optimization: a full disk or a locked folder only costs a refetch. */
export function writeCache(dir: string, family: CachedFamily): void {
  try {
    mkdirSync(dir, { recursive: true });
    for (const file of family.files) writeFileSync(path.join(dir, file.name), file.bytes);
    writeFileAtomic(
      path.join(dir, "family.json"),
      JSON.stringify({ css: family.css, files: family.files.map((file) => file.name) }),
      { durable: false }
    );
  } catch (error) {
    noteSuppressedError("design-system-font-cache.cache-write", error, "best-effort");
  }
}

export function readCacheQuiet(dir: string): CachedFamily | null {
  return existsSync(path.join(dir, "family.json")) ? readCache(dir) : null;
}
