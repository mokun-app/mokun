import { absolutizeMarkdownUrls } from "../../utils/html-to-markdown.js";

/**
 * A page is an index (a table of contents, a link directory) when at least this
 * share of its characters sit on lines that only link; its links are the
 * content, so they are kept.
 * @provenance design
 */
const INDEX_PAGE_LINK_SHARE = 0.5;

/** One markdown link, its text allowing images (`[![logo](a.png)](/)`); images are not links. */
const LINK_RE = /(?<!!)\[((?:[^[\]]|!\[[^\]]*\]\([^)]*\))*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const LETTER_OR_NUMBER_RE = /[\p{L}\p{N}]/u;

/** A line whose only words are link texts: a menu, a footer row, a "related" list. */
function isLinkOnlyLine(line: string): boolean {
  if (/^\s*#/.test(line)) return false;
  const rest = line.replace(LINK_RE, "");
  return rest !== line && !LETTER_OR_NUMBER_RE.test(rest);
}

/** A paragraph line of the page's own words: not a heading, not only links. */
function isProseLine(line: string): boolean {
  return !/^\s*#/.test(line) && LETTER_OR_NUMBER_RE.test(line) && !isLinkOnlyLine(line);
}

/**
 * The page as a reader takes it in: link-only lines before the first and after
 * the last line of prose are the site's chrome (menus, footers) and go; a
 * link list inside the content ("Downloads", "Further reading") stays whole,
 * its targets made absolute, so the model can open what the page points to.
 * Links inside prose keep their text only, so the passages chosen for a goal
 * are words, not URL paths. An index page keeps every link, made absolute.
 */
export function readablePageMarkdown(markdown: string, pageUrl: string): string {
  const lines = markdown.split("\n");
  const linkOnlyChars = lines.reduce(
    (sum, line) => sum + (isLinkOnlyLine(line) ? line.length : 0),
    0
  );
  if (linkOnlyChars >= markdown.length * INDEX_PAGE_LINK_SHARE) {
    return absolutizeMarkdownUrls(markdown, pageUrl);
  }
  const first = lines.findIndex(isProseLine);
  const last = lines.findLastIndex(isProseLine);
  const kept = lines.flatMap((line, index) => {
    if (!isLinkOnlyLine(line)) return [line.replace(LINK_RE, (_match, text: string) => text)];
    return index > first && index < last ? [line] : [];
  });
  return absolutizeMarkdownUrls(kept.join("\n").replace(/\n{3,}/g, "\n\n"), pageUrl);
}
