/**
 * The one HTML → Markdown converter: pages and fragments are parsed into a
 * real DOM (`linkedom` — nothing is fetched, executed or rendered), an article
 * is lifted out with Readability when the caller reads a whole page, and
 * Turndown writes the Markdown. HTML is not a regular language, so nesting and
 * unclosed tags are the parser's job, never a pattern's.
 */
import { createRequire } from "node:module";

import type { Readability as ReadabilityClass } from "@mozilla/readability";
import type * as Linkedom from "linkedom";
import type TurndownService from "turndown";

import { loadOnce } from "../utils/load-once.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { trimEnds } from "../utils/char-trim.js";

// The parser, article finder and writer load on the first conversion; a start without one never pays for them.
const requireOwn = createRequire(import.meta.url);
const linkedom = loadOnce(() => requireOwn("linkedom") as typeof Linkedom);
// Readability and Turndown read any DOM-shaped node; their types name the DOM lib this package
// compiles without, so they are typed here for the `Dom` / `DomElement` they are handed.
const readability = loadOnce(
  () =>
    requireOwn("@mozilla/readability") as {
      Readability: new (
        document: Dom,
        options?: ConstructorParameters<typeof ReadabilityClass>[1]
      ) => ReadabilityClass;
    }
);
type DomTurndown = Omit<TurndownService, "turndown"> & { turndown(node: DomElement): string };
const turndown = loadOnce(
  () => requireOwn("turndown") as new (options?: TurndownService.Options) => DomTurndown
);

/** Elements that are never content, whatever the page. */
const NOISE_SELECTOR = "script, style, noscript, iframe, svg, canvas, template, head, dialog";
/** Page chrome: removed unless it is the page (see `removeChrome`). */
const CHROME_SELECTOR = "nav, footer, aside, form, button, select";

/** Floor of the readable text (Latin-equivalent chars) an article must carry.
 * @provenance design */
const MIN_ARTICLE_CHARS = 280;
/** Share of the page's text an article must hold, or the page is a table, index or result list.
 * @provenance design */
const MIN_ARTICLE_SHARE = 0.3;
/** Share of a page's text that must stay outside page chrome for the chrome to be removed.
 * @provenance design */
const MIN_CHROME_REMAINDER = 0.1;
/** Element count past which Readability gives up and the whole document is read.
 * @provenance cap */
const ARTICLE_MAX_ELEMENTS = 60_000;
/** Element nesting past which the page is read as plain text: the tree walkers below recurse per level.
 * @provenance cap */
const MAX_TREE_DEPTH = 200;
/** Head of a page scanned for `<title>`.
 * @provenance cap */
const TITLE_SCAN_CHARS = 65_536;

export interface HtmlToMarkdownOptions {
  /** Relative link and image targets are resolved against this page URL. */
  baseUrl?: string;
  /** A whole fetched page: take its article, falling back to the full document. A known fragment leaves this off. */
  article?: boolean;
}

let decodeTarget: DomElement | null | undefined;

/** Decode HTML character references (named, decimal, hex) with the DOM's own table. */
export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  try {
    decodeTarget ??= parseDom("<!doctype html><html><body><div></div></body></html>").querySelector(
      "div"
    );
    const decodeNode = decodeTarget;
    if (!decodeNode) return text;
    // `<` is escaped first so markup in the input stays text, as before.
    decodeNode.innerHTML = text.replace(/</g, "&lt;");
    return (decodeNode.textContent ?? text).replace(/\u00a0/g, " ");
  } catch (error) {
    noteSuppressedError("html-to-markdown.decodeEntities", error, "probe");
    return text;
  }
}

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/** A relative URL resolved against the page URL; unchanged when absolute or unresolvable. */
function resolveAgainst(url: string | undefined, baseUrl: string | undefined): string | undefined {
  if (!url || !baseUrl || URL_SCHEME_RE.test(url) || url.startsWith("#")) return url;
  try {
    return new URL(url, baseUrl).toString();
  } catch (error) {
    noteSuppressedError("html-to-markdown.resolveAgainst", error, "probe");
    return url;
  }
}

/**
 * Relative link and image targets of fetched Markdown made absolute against
 * the page URL — for every engine's output (static, donsetch, crawl4ai), so a
 * reader never has to rebuild a URL from a page path.
 */
export function absolutizeMarkdownUrls(markdown: string, pageUrl: string): string {
  if (!/^https?:\/\//i.test(pageUrl)) return markdown;
  return markdown.replace(
    /\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g,
    (match, target: string, title: string) => {
      const resolved = resolveAgainst(target, pageUrl);
      return resolved && resolved !== target ? `](${resolved}${title})` : match;
    }
  );
}

/** The slice of the DOM used here; the runtime compiles without the DOM lib. */
interface DomElement {
  nodeName: string;
  textContent: string | null;
  children: ArrayLike<DomElement>;
  parentElement: DomElement | null;
  remove(): void;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  closest(selector: string): DomElement | null;
  getAttribute(name: string): string | null;
  innerHTML: string;
}
interface Dom {
  body: DomElement | null;
  documentElement: DomElement | null;
  querySelector(selector: string): DomElement | null;
  cloneNode(deep: boolean): Dom;
}

/** linkedom's and Turndown's nodes are typed for the DOM lib this package compiles without; `Dom` and `DomElement` are what they are used as. */
function domElement(node: unknown): DomElement {
  return node as DomElement;
}

function parseDom(source: string): Dom {
  // linkedom types `parseHTML` as a Window, which the DOM-lib-free build gives no `document`.
  return (linkedom().parseHTML(source) as unknown as { document: Dom }).document;
}

/** A parsed document for callers that walk the tree themselves; type it at the call site. */
export function parseHtmlTree(source: string): unknown {
  return parseDom(source);
}

/** Does this text look like an HTML document rather than Markdown or plain text? */
export function looksLikeHtml(text: string): boolean {
  const head = text.slice(0, 2_000).toLowerCase();
  return (
    head.includes("<!doctype html") ||
    head.includes("<html") ||
    (head.includes("<head") && head.includes("<body")) ||
    /<(div|nav|script|section|article|main)[\s>]/.test(head)
  );
}

const DOCUMENT_START_RE = /<(?:!doctype|html|head|body)[\s>]/i;

/** A document is parsed as is; a fragment gets a body so no part of it is lost to the head. */
function parseDocument(html: string): Dom {
  const source = DOCUMENT_START_RE.test(html.slice(0, 2_000))
    ? html
    : `<!doctype html><html><head></head><body>${html}</body></html>`;
  return parseDom(source);
}

function rootOf(document: Dom): DomElement | null {
  return document.body ?? document.documentElement ?? null;
}

function textLength(element: DomElement): number {
  return latinEquivalentLength((element.textContent ?? "").replace(/\s+/g, " ").trim());
}

function exceedsDepth(root: DomElement, limit: number): boolean {
  const pending: Array<[DomElement, number]> = [[root, 1]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [element, depth] = next;
    if (depth > limit) return true;
    for (const child of Array.from(element.children)) pending.push([child, depth + 1]);
  }
  return false;
}

function removeAll(root: DomElement, selector: string): void {
  for (const element of Array.from(root.querySelectorAll(selector))) element.remove();
}

/**
 * Drop nav, footer, forms and the like — unless they carry the page: a site
 * whose whole body sits in one `<form>` keeps its text.
 */
function removeChrome(root: DomElement): void {
  const chrome = Array.from(root.querySelectorAll(CHROME_SELECTOR)).filter(
    (element) => !element.parentElement?.closest(CHROME_SELECTOR)
  );
  const total = textLength(root);
  let chromeText = 0;
  for (const element of chrome) chromeText += textLength(element);
  if (total - chromeText < MIN_CHROME_REMAINDER * total) return;
  for (const element of chrome) element.remove();
}

/** The article Readability finds, or null when it is missing or too small a part of the page. */
function readArticle(document: Dom, pageLength: number): DomElement | null {
  try {
    const parsed = new (readability().Readability)(document.cloneNode(true), {
      keepClasses: true,
      maxElemsToParse: ARTICLE_MAX_ELEMENTS
    }).parse();
    if (!parsed?.content) return null;
    const articleLength = latinEquivalentLength(
      (parsed.textContent ?? "").replace(/\s+/g, " ").trim()
    );
    if (articleLength < MIN_ARTICLE_CHARS || articleLength < MIN_ARTICLE_SHARE * pageLength) {
      return null;
    }
    return rootOf(parseDocument(parsed.content));
  } catch (error) {
    noteSuppressedError("html-to-markdown.readArticle", error, "best-effort");
    return null;
  }
}

function codeLanguage(pre: DomElement): string {
  const code = pre.querySelector("code");
  const classes = `${code?.getAttribute("class") ?? ""} ${pre.getAttribute("class") ?? ""}`;
  return classes.match(/(?:language|lang)-([\w+-]+)/i)?.[1] ?? "";
}

function listItemPrefix(item: DomElement): string {
  const parent = item.parentElement;
  if (!parent || parent.nodeName !== "OL") return "- ";
  const start = Number.parseInt(parent.getAttribute("start") ?? "1", 10);
  const position = Array.from(parent.children).indexOf(item);
  return `${(Number.isFinite(start) ? start : 1) + position}. `;
}

function tableCellText(content: string): string {
  // A literal pipe would shift every following column.
  return content
    .replace(/\s*\n+\s*/g, " ")
    .trim()
    .replace(/\|/g, "\\|");
}

function isFirstRow(row: DomElement): boolean {
  return row.closest("table")?.querySelector("tr") === row;
}

function addTableRules(service: DomTurndown): void {
  service.addRule("tableCell", {
    filter: ["th", "td"],
    replacement: (content) => `${tableCellText(content)} | `
  });
  service.addRule("tableRow", {
    filter: "tr",
    replacement: (content, node) => {
      const row = domElement(node);
      const cells = row.children.length;
      const line = `| ${content.trim()}\n`;
      return isFirstRow(row) ? `${line}|${" --- |".repeat(Math.max(cells, 1))}\n` : line;
    }
  });
  service.addRule("tableSection", {
    filter: ["thead", "tbody", "tfoot", "caption"],
    replacement: (content) => content
  });
  service.addRule("table", {
    filter: "table",
    replacement: (content) => `\n\n${content.trim()}\n\n`
  });
}

function addContentRules(service: DomTurndown, baseUrl: string | undefined): void {
  service.addRule("fencedCode", {
    filter: "pre",
    replacement: (_content, node) => {
      const pre = domElement(node);
      const code = trimEnds(pre.textContent ?? "", "\n");
      const longestRun = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(Math.max(3, longestRun + 1));
      return `\n\n${fence}${codeLanguage(pre)}\n${code}\n${fence}\n\n`;
    }
  });
  // Parsers differ on where an unclosed <b> ends; marks that span blocks would
  // leave dangling delimiters, so they are written only around one line.
  service.addRule("emphasis", {
    filter: ["strong", "b", "em", "i"],
    replacement: (content, node) => {
      if (!content.trim() || content.includes("\n")) return content;
      const strong = /^(?:STRONG|B)$/.test(domElement(node).nodeName);
      return strong ? `**${content}**` : `*${content}*`;
    }
  });
  service.addRule("listItem", {
    filter: "li",
    replacement: (content, node) => {
      const prefix = listItemPrefix(domElement(node));
      const body = trimEnds(content, "\n").replace(/\n/g, `\n${" ".repeat(prefix.length)}`);
      return body ? `${prefix}${body}\n` : "";
    }
  });
  // The href is how the agent reaches the next page; relative ones stay fetchable.
  service.addRule("link", {
    filter: "a",
    replacement: (content, node) => {
      const text = content.replace(/\s*\n+\s*/g, " ").trim();
      const href = domElement(node).getAttribute("href")?.trim();
      if (!text) return "";
      if (!href || href.startsWith("#") || /^(?:javascript|vbscript|data):/i.test(href))
        return text;
      return `[${text}](${resolveAgainst(href, baseUrl)})`;
    }
  });
  // A described image keeps an absolute src, so a screenshot is fetchable as is;
  // undescribed and inline-data ones are decoration.
  service.addRule("image", {
    filter: "img",
    replacement: (_content, node) => {
      const image = domElement(node);
      const alt = image.getAttribute("alt");
      if (!alt) return "";
      const src = resolveAgainst(image.getAttribute("src") ?? undefined, baseUrl);
      return src && !/^data:/i.test(src) ? `![${alt}](${src})` : `![${alt}]`;
    }
  });
}

function createService(baseUrl: string | undefined): DomTurndown {
  const service = new (turndown())({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    emDelimiter: "*",
    strongDelimiter: "**",
    hr: "---",
    br: ""
  });
  // Page text is read by a model, not re-rendered: `snake_case` stays unescaped.
  service.escape = (text) => text;
  addContentRules(service, baseUrl);
  addTableRules(service);
  return service;
}

function tidy(markdown: string): string {
  return markdown.replace(/\n{3,}/g, "\n\n").trim();
}

function convert(html: string, options: HtmlToMarkdownOptions): string {
  const document = parseDocument(html);
  const page = rootOf(document);
  if (!page) return "";
  if (exceedsDepth(page, MAX_TREE_DEPTH)) return plainText(html);
  removeAll(page, NOISE_SELECTOR);
  const content = (options.article ? readArticle(document, textLength(page)) : null) ?? page;
  removeChrome(content);
  return tidy(createService(options.baseUrl).turndown(content));
}

/**
 * Convert an HTML document or fragment to readable Markdown. Never throws: a
 * page the parser or converter cannot handle comes back as its plain text.
 */
export function htmlToMarkdown(html: string, options: HtmlToMarkdownOptions = {}): string {
  if (html.trim().length === 0) return "";
  try {
    return convert(html, options);
  } catch (error) {
    noteSuppressedError("html-to-markdown.convert", error, "best-effort");
    return plainText(html);
  }
}

function plainText(html: string): string {
  try {
    const page = rootOf(parseDocument(html));
    if (page) removeAll(page, NOISE_SELECTOR);
    return tidy((page?.textContent ?? "").replace(/[ \t]+/g, " "));
  } catch (error) {
    noteSuppressedError("html-to-markdown.plainText", error, "best-effort");
    return "";
  }
}

/**
 * Extract the page title from raw HTML, for use as a Markdown H1 when the
 * page body doesn't start with a heading.
 */
export function extractTitle(html: string): string | undefined {
  try {
    const title = parseDocument(html.slice(0, TITLE_SCAN_CHARS)).querySelector("title");
    const text = (title?.textContent ?? "").replace(/\s+/g, " ").trim();
    return text.length > 0 ? text : undefined;
  } catch (error) {
    noteSuppressedError("html-to-markdown.extractTitle", error, "best-effort");
    return undefined;
  }
}
