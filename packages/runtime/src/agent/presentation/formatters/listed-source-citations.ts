import type { MessageCitation } from "../../../contracts/message-citation.js";
import { trimTrailing } from "../../../utils/char-trim.js";

/**
 * Most characters per source line of a result that is a source list. Measured on
 * a wiki MCP server: search results 234–244 chars per listed item, article
 * bodies 5,400+ per link line (external links, authority records).
 * @provenance calibrated
 */
const LIST_CHARS_PER_SOURCE = 2_000;

const URL_LINE = /^[-*]?\s*<?(https?:\/\/[^\s<>]+)>?$/i;
const LABELLED_URL_LINE = /^[-*]?\s*[^\s:][^:\n]{0,38}:\s*<?(https?:\/\/[^\s<>]+)>?$/i;
const LINK_LINE = /^[-*]?\s*\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)$/i;
const HEADING_LINE = /^#{1,6}\s+(.+)$/;
const BOLD_LINE = /^[-*]?\s*\*\*(.+?)\*\*/;

function titleOf(line: string): string | undefined {
  const text = (HEADING_LINE.exec(line)?.[1] ?? BOLD_LINE.exec(line)?.[1])
    ?.replace(/[*_`]/g, "")
    .replace(/[:：]\s*$/, "")
    .trim();
  return text || undefined;
}

export function extractListedSourceCitations(output: string): MessageCitation[] {
  const lines = output.split("\n").map((line) => line.trim());
  const citations: MessageCitation[] = [];
  let itemStart = 0;
  lines.forEach((line, index) => {
    const link = LINK_LINE.exec(line);
    const url = link?.[2] ?? URL_LINE.exec(line)?.[1] ?? LABELLED_URL_LINE.exec(line)?.[1];
    if (!url) return;
    let title = link && !/^https?:\/\//i.test(link[1]!) ? link[1]!.trim() : undefined;
    for (let back = index - 1; !title && back >= itemStart; back--) {
      title = titleOf(lines[back]!);
    }
    itemStart = index + 1;
    citations.push({ url: trimTrailing(url, ".,;)"), ...(title ? { title } : {}) });
  });
  return citations.length * LIST_CHARS_PER_SOURCE >= output.length ? citations : [];
}
