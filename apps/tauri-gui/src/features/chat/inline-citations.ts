/**
 * Inline citation markdown — port of Swift `ChatCitationFormatter`
 * (`ChatCitationFormatting.swift`) and `CitationInlineChip.number` /
 * `CitationURLMatcher` (`CitationViews.swift`). The runtime ships sources as
 * `StoreMessage.citations` on web tool results (`formatters/citations.ts`);
 * the answer text may carry `[n]` / `[Sn]` markers, bare source URLs, or
 * nothing. Every form is normalised to `[n](<url>)` links, which the markdown
 * renderer paints as round accent chips.
 *
 * Fenced blocks and code spans (split on backticks) are never rewritten.
 */

import type { ChatCitation } from "../../domain/presentation.js";
import type { CitationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import { trimEnds } from "../../domain/char-trim.js";
import { mapOutsideFences, scanFences } from "../../ui/markdown/markdown-parser.js";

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

/** Swift `ChatCitationFormatter.citationMarkdownLink` — plain digits. */
export function citationMarkdownLink(number: number, url: string): string {
  return `[${number}](<${url}>)`;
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
 * Dedupe by URL preserving order (Swift `dedupedCitations`). Never capped: an
 * answer's `[n]` markers index this list.
 */
export function dedupeCitations(citations: ReadonlyArray<ChatCitation>): ChatCitation[] {
  const seen = new Set<string>();
  const out: ChatCitation[] = [];
  for (const citation of citations) {
    if (seen.has(citation.url)) continue;
    seen.add(citation.url);
    out.push(citation);
  }
  return out;
}

/** Apply `transform` to text outside fenced blocks and inline code spans only. */
function outsideCode(input: string, transform: (part: string) => string): string {
  return mapOutsideFences(input, (prose) =>
    prose
      .split("`")
      .map((part, index) => (index % 2 === 0 ? transform(part) : part))
      .join("`")
  );
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const MARKER_RE = /\[(?:S)?([1-9][0-9]?)\]/g;

interface MarkerHit {
  start: number;
  end: number;
  number: number;
}

/**
 * Swift `citationMarkerPattern` — standalone `[n]` / `[Sn]` only: not preceded
 * by a word char or `[`, not followed by `(` (already a link). Scanned
 * manually so no regex lookbehind is required of the webview.
 */
function findMarkers(input: string): MarkerHit[] {
  const hits: MarkerHit[] = [];
  for (const match of input.matchAll(MARKER_RE)) {
    const start = match.index;
    const end = start + match[0].length;
    const before = start > 0 ? input[start - 1]! : "";
    if (before === "[" || (before && WORD_CHAR.test(before))) continue;
    if (input[end] === "(") continue;
    hits.push({ start, end, number: Number(match[1]) });
  }
  return hits;
}

function replaceMarkers(input: string, citations: ReadonlyArray<ChatCitation>): string {
  let output = input;
  for (const hit of findMarkers(input).reverse()) {
    if (hit.number < 1 || hit.number > citations.length) continue;
    const link = citationMarkdownLink(hit.number, citations[hit.number - 1]!.url);
    output = output.slice(0, hit.start) + link + output.slice(hit.end);
  }
  return output;
}

function stripOrphanMarkers(input: string): string {
  return outsideCode(input, (part) => {
    let output = part;
    for (const hit of findMarkers(part).reverse()) {
      output = output.slice(0, hit.start) + output.slice(hit.end);
    }
    return output.replace(/\s+([,.;:!?])/g, "$1");
  });
}

function containsValidMarkers(input: string, citations: ReadonlyArray<ChatCitation>): boolean {
  return input
    .split("`")
    .some(
      (part, index) =>
        index % 2 === 0 &&
        findMarkers(part).some((hit) => hit.number >= 1 && hit.number <= citations.length)
    );
}

function containsProcessedLinks(input: string, citations: ReadonlyArray<ChatCitation>): boolean {
  return citations.some((citation, index) =>
    input.includes(citationMarkdownLink(index + 1, citation.url))
  );
}

/** Swift `collapseMalformedCitationLinks`. */
function collapseMalformedLinks(input: string): string {
  return input
    .replace(/\[(\d{1,2})\]\(<([^>]+)>\)\(<\2>\)/g, "[$1](<$2>)")
    .replace(/\[(\d{1,2})\]\(<([^>]+)>\)\(\2\)/g, "[$1](<$2>)")
    .replace(/(\d{1,2})\((https?:\/\/[^)\s]+)\)(?=\s|[,.;:!?)]|$)/g, "[$1](<$2>)");
}

// ── Auto-insert: attach each source to its best-matching prose line ─────────

const IGNORED_TOKENS = new Set([
  "about",
  "after",
  "forum",
  "forums",
  "https",
  "index",
  "mugen",
  "portal",
  "search",
  "source",
  "sources",
  "topic",
  "world"
]);

function searchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.-]+/gu, " ")
    .trim();
}

function citationHost(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return "";
  }
}

function matchTokens(citation: ChatCitation): string[] {
  const tokens: string[] = [];
  const host = citationHost(citation.url);
  if (host) {
    tokens.push(host, host.replace(/\./g, ""));
    const labels = host.split(".");
    for (const label of labels) {
      if (label.length >= 5 && !IGNORED_TOKENS.has(label)) tokens.push(label);
    }
    if (labels.length >= 2) tokens.push(labels.slice(-2).join("."));
  }
  if (citation.title) {
    const titleTokens = searchText(citation.title)
      .split(" ")
      .filter((token) => token.length >= 5 && !IGNORED_TOKENS.has(token));
    tokens.push(...titleTokens.slice(0, 4));
  }
  return [...new Set(tokens.filter((token) => token.length > 0))];
}

function isAnnotatable(trimmed: string): boolean {
  if ([...trimmed].length < 24) return false;
  if (trimmed.startsWith("#") || trimmed.startsWith("|") || trimmed.startsWith("![")) return false;
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) return false;
  if (trimmed.toLowerCase() === "sources") return false;
  // Intro header line ("Key points:").
  if (trimmed.endsWith(":") && !trimmed.includes(".")) return false;
  return true;
}

function rankedCandidates(lines: string[]): number[] {
  const annotatable: number[] = [];
  const { fenced } = scanFences(lines);
  lines.forEach((line, index) => {
    if (!fenced[index] && isAnnotatable(line.trim())) annotatable.push(index);
  });
  const numbered = annotatable.filter((index) => /^\d+\.\s/.test(lines[index]!.trim()));
  const body = annotatable.filter((index) => !/^\d+\.\s/.test(lines[index]!.trim()));
  return [...numbered, ...body];
}

function appendLink(line: string, number: number, url: string): string {
  const link = citationMarkdownLink(number, url);
  if (line.trim().includes(`](<${url}>)`)) return line;
  return line.endsWith("  ") ? `${line.slice(0, -2)} ${link}  ` : `${line} ${link}`;
}

function autoInsertLinks(input: string, citations: ReadonlyArray<ChatCitation>): string {
  const original = input.split("\n");
  const lines = [...original];
  const candidates = rankedCandidates(original);
  if (candidates.length === 0) return input;
  const limit = Math.min(citations.length, 8);
  const usedLines = new Set<number>();
  let cited = 0;
  for (let source = 0; source < limit; source += 1) {
    const tokens = matchTokens(citations[source]!);
    if (tokens.length === 0) continue;
    let best: { index: number; score: number } | null = null;
    for (const index of candidates) {
      if (usedLines.has(index)) continue;
      const haystack = searchText(original[index]!);
      const score = tokens.reduce(
        (sum, token) =>
          haystack.includes(token) ? sum + Math.max(6, Math.min(token.length, 24)) : sum,
        0
      );
      if (score >= 8 && (best === null || score > best.score)) best = { index, score };
    }
    if (!best) continue;
    lines[best.index] = appendLink(lines[best.index]!, source + 1, citations[source]!.url);
    usedLines.add(best.index);
    cited += 1;
  }
  if (cited > 0) return lines.join("\n");
  let next = 0;
  for (const index of candidates) {
    if (next >= limit) break;
    lines[index] = appendLink(lines[index]!, next + 1, citations[next]!.url);
    next += 1;
  }
  return lines.join("\n");
}

// ── Bare source URLs → numbered links ────────────────────────────────────────

function replaceBareUrls(input: string, citations: ReadonlyArray<ChatCitation>): string {
  return outsideCode(input, (part) => {
    const matches = [...part.matchAll(/https?:\/\/[^\s\])<>]+/gi)].reverse();
    let output = part;
    for (const match of matches) {
      const start = match.index;
      const url = match[0];
      const end = start + url.length;
      if (part.slice(Math.max(0, start - 3), start) === "](<") continue;
      if (start >= 1 && part[start - 1] === "<") continue;
      // Deliberate deviation: a markdown link destination `[text](url)` keeps
      // its own label instead of nesting a citation link inside it.
      if (part.slice(Math.max(0, start - 2), start) === "](") continue;
      const index = citations.findIndex((citation) => citationUrlsMatch(citation.url, url));
      if (index < 0) continue;
      const link = citationMarkdownLink(index + 1, citations[index]!.url);
      const wrapped = start > 0 && part[start - 1] === "(" && part[end] === ")";
      output = wrapped
        ? `${output.slice(0, start - 1)} ${link}${output.slice(end + 1)}`
        : output.slice(0, start) + link + output.slice(end);
    }
    return output;
  });
}

/** Swift `ChatCitationFormatter.markdownWithInlineCitations`. */
export function markdownWithInlineCitations(
  input: string,
  citations: ReadonlyArray<ChatCitation>
): string {
  if (citations.length === 0) return stripOrphanMarkers(input);
  const normalized = collapseMalformedLinks(input);
  let linked: string;
  if (containsProcessedLinks(normalized, citations)) linked = normalized;
  else if (containsValidMarkers(normalized, citations)) {
    linked = outsideCode(normalized, (part) => replaceMarkers(part, citations));
  } else linked = autoInsertLinks(normalized, citations);
  return replaceBareUrls(linked, citations);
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
