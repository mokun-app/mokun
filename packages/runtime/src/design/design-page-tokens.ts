import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { decodeUriComponentOrRaw } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { readDesignTokens, readDesignTweaks, type DesignToken } from "./design-edits.js";
import type { DesignPageTweak } from "./design-tweaks.js";

/**
 * A linked stylesheet worth reading for tokens is a small local file.
 * @provenance cap
 */
const MAX_LINKED_CSS_BYTES = 512 * 1024;

/**
 * Reads the local stylesheets a page links, resolved against the page's
 * folder and kept inside `containRoot` (a page never reads files outside its
 * project).
 */
function linkedStylesheetReader(
  pageAbs: string,
  containRoot: string
): (href: string) => string | null {
  const base = path.dirname(pageAbs);
  const root = path.resolve(containRoot);
  return (href) => {
    if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(href)) return null;
    const file = path.resolve(base, decodeUriComponentOrRaw(href.replace(/[?#].*$/, "")));
    const relative = path.relative(root, file);
    if (relative.startsWith("..") || path.isAbsolute(relative) || !/\.css$/i.test(file)) {
      return null;
    }
    try {
      if (statSync(file).size > MAX_LINKED_CSS_BYTES) return null;
      return readFileSync(file, "utf8");
    } catch (error) {
      noteSuppressedError("design-page-tokens.read-linked", error, "probe");
      return null;
    }
  };
}

/** The tokens of a page file: its own `<style>` blocks plus the local stylesheets it links. */
export function readPageDesignTokens(pageAbs: string, containRoot: string): DesignToken[] {
  return readDesignTokens(
    readFileSync(pageAbs, "utf8"),
    linkedStylesheetReader(pageAbs, containRoot)
  );
}

/** The tweaks a page file declares, with their current values. */
export function readPageDesignTweaks(pageAbs: string, containRoot: string): DesignPageTweak[] {
  return readDesignTweaks(
    readFileSync(pageAbs, "utf8"),
    linkedStylesheetReader(pageAbs, containRoot)
  );
}
