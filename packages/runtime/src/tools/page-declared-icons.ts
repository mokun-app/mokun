/**
 * The icons an HTML page declares (`link rel=icon`, then `apple-touch-icon`),
 * read from its head while the page is converted — what `web-page-favicon.ts`
 * picks a source's icon from. Parsing only: nothing is fetched here.
 */

import { parseHtmlTree } from "../utils/html-to-markdown.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Head of a page scanned for `<link rel=icon>`.
 * @provenance cap
 */
const HEAD_SCAN_CHARS = 65_536;

interface LinkElement {
  getAttribute(name: string): string | null;
}

interface HeadTree {
  querySelectorAll(selector: string): ArrayLike<LinkElement>;
}

function iconRank(rel: string): number | null {
  const tokens = rel.toLowerCase().split(/\s+/);
  if (tokens.includes("mask-icon")) return null;
  if (tokens.includes("icon")) return 0;
  return tokens.includes("apple-touch-icon") || tokens.includes("apple-touch-icon-precomposed")
    ? 1
    : null;
}

/** The absolute addresses of the icons an HTML document declares, `icon` before `apple-touch-icon`. */
export function declaredIconHrefs(html: string, baseUrl: string): string[] {
  try {
    const tree = parseHtmlTree(html.slice(0, HEAD_SCAN_CHARS)) as HeadTree;
    const ranked: Array<{ rank: number; href: string }> = [];
    for (const link of Array.from(tree.querySelectorAll("link[rel][href]"))) {
      const rank = iconRank(link.getAttribute("rel") ?? "");
      const raw = link.getAttribute("href")?.trim();
      if (rank === null || !raw) continue;
      const href = URL.canParse(raw, baseUrl) ? new URL(raw, baseUrl).href : null;
      if (href) ranked.push({ rank, href });
    }
    return ranked.sort((a, b) => a.rank - b.rank).map((entry) => entry.href);
  } catch (error) {
    noteSuppressedError("page-declared-icons.read", error, "best-effort");
    return [];
  }
}
