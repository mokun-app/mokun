/**
 * Research search sources beside the web: a read-only integration the user
 * turned on that answers a query with linked results (an encyclopedia, a
 * catalogue). The host decides which ones a chat may use — enabled, connected,
 * declared read-only and allowed outright by the permission rules — and the
 * research run reads their links like any search hit.
 */

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { trimTrailing } from "../utils/text-utils.js";

export interface ResearchSearchHit {
  title: string;
  url: string;
  snippet?: string;
}

export interface ResearchSearchSource {
  /** The integration's id (the MCP server name). */
  id: string;
  search(query: string): Promise<ResearchSearchHit[]>;
}

const LINK = /https?:\/\/[^\s<>()[\]"'`]+/;
/**
 * Latin-character equivalents kept of a hit's title, the length a web search
 * candidate keeps (`deep-research-sources.ts`).
 * @provenance derived
 */
const TITLE_CHARS = 160;
/**
 * Latin-character equivalents kept of a hit's snippet, as for a web search candidate.
 * @provenance derived
 */
const SNIPPET_CHARS = 500;

function cut(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.slice(0, latinEquivalentCutIndex(flat, max)).trim();
}

/** A line without the markdown emphasis and heading marks around it. */
function plainLine(line: string): string {
  return line
    .replace(/^[#>\-\s]+/, "")
    .replace(/[*_`]+/g, "")
    .trim();
}

function hitOf(lines: readonly string[], url: string): ResearchSearchHit {
  const text = lines.join(" ").replace(LINK, " ");
  // A leading bold span is the result's title (`**Title** snippet …`).
  const bold = text.match(/^\s*\*\*([^*]+)\*\*/);
  const titleText = bold ? bold[1]! : (lines[0] ?? "").replace(LINK, " ");
  const rest = bold ? text.slice(bold[0].length) : lines.slice(1).join(" ").replace(LINK, " ");
  const title = cut(plainLine(titleText), TITLE_CHARS) || url;
  const snippet = cut(plainLine(rest), SNIPPET_CHARS);
  return { title, url, ...(snippet ? { snippet } : {}) };
}

/**
 * Hits from a tool's text answer: the lines up to and including one that
 * carries a link are one hit — a leading bold span (else its first line) the
 * title, the link the source, the rest the snippet. A blank line starts over.
 */
export function linkedResultsOf(text: string): ResearchSearchHit[] {
  const hits: ResearchSearchHit[] = [];
  let pending: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      pending = [];
      continue;
    }
    pending.push(line);
    const url = trimTrailing(line.match(LINK)?.[0] ?? "", ".,;:");
    if (!url) continue;
    hits.push(hitOf(pending, url));
    pending = [];
  }
  return hits;
}
