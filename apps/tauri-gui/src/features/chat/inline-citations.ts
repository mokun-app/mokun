/**
 * Citation chips. The runtime links an answer's source markers when it commits
 * it (`formatters/citation-marker-links.ts`), so the text arrives as
 * `[n](<url>)` and is rendered as stored; this module reads those links and the
 * message's `citations` for display.
 */

import type { ChatCitation } from "../../domain/presentation.js";
import type { CitationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import { trimEnds } from "../../domain/char-trim.js";

/** Chip / row domain label: host without `www.`, or the file name of a local source. */
export function citationHostLabel(target: CitationOpenTarget): string {
  if (target.kind === "managedPath") {
    const parts = target.path.split(/[\\/]/);
    return parts[parts.length - 1] || target.path;
  }
  const href = target.href;
  try {
    const host = new URL(href).host;
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return href;
  }
}

/** Swift `CitationURLMatcher.normalize`. */
export function normalizeCitationUrl(raw: string): string {
  const trimmed = raw.trim();
  let url: URL | null = null;
  try {
    url = new URL(trimmed);
  } catch {
    url = null;
  }
  const scheme = url?.protocol.replace(/:$/, "").toLowerCase();
  if (!url || (scheme !== "http" && scheme !== "https")) {
    return trimEnds(trimmed.toLowerCase(), "/");
  }
  let host = url.hostname.toLowerCase();
  if (host.startsWith("www.")) host = host.slice(4);
  let path = url.pathname;
  if (path === "/") path = "";
  if (path.endsWith("/")) path = path.slice(0, -1);
  return `${scheme}://${host}${path}${url.search}`;
}

export function citationUrlsMatch(lhs: string, rhs: string): boolean {
  return normalizeCitationUrl(lhs) === normalizeCitationUrl(rhs);
}

const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function fromSuperscript(text: string): string {
  return [...text]
    .map((char) => {
      const index = SUPERSCRIPT_DIGITS.indexOf(char);
      return index >= 0 ? String(index) : char;
    })
    .join("");
}

/** Swift `CitationInlineChip.number(fromLinkLabel:url:sources:)`. */
export function citationChipNumber(
  label: string,
  href: string,
  sources: ReadonlyArray<ChatCitation>
): number | null {
  const trimmed = label.trim();
  for (const candidate of [trimmed, fromSuperscript(trimmed)]) {
    if (/^\d+$/.test(candidate)) {
      const parsed = Number(candidate);
      if (parsed >= 1 && parsed <= 99) return parsed;
    }
  }
  const index = sources.findIndex((source) => citationUrlsMatch(source.url, href));
  if (index < 0) return null;
  if (trimmed.length === 0) return index + 1;
  if (citationUrlsMatch(trimmed, href) || citationUrlsMatch(trimmed, sources[index]!.url)) {
    return index + 1;
  }
  return null;
}

/**
 * Swift `CitationInlineChip.chipDiameter` / `renderChipImage`: round accent
 * badge sized from the chat font, monospaced white digits, sitting
 * `0.18 × fs − 0.30 × d` above the baseline.
 */
export function citationChipMetrics(
  number: number,
  fontSize: number
): { diameter: number; digitSize: number; baselineOffset: number } {
  const base = Math.max(14, Math.min(20, fontSize * 0.92));
  const diameter = number >= 10 ? base + 3 : base;
  return {
    diameter,
    digitSize: diameter * (number >= 10 ? 0.46 : 0.54),
    baselineOffset: fontSize * 0.18 - diameter * 0.3
  };
}
