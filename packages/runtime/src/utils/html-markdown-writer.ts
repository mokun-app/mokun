/**
 * The Turndown service that writes a parsed document as Markdown, with the
 * rules for code, emphasis, lists, links, images and tables.
 */
import { createRequire } from "node:module";
import type TurndownService from "turndown";
import { loadOnce } from "./load-once.js";
import { noteSuppressedError } from "./unknown-error.js";
import { trimEnds } from "./char-trim.js";

const requireOwn = createRequire(import.meta.url);
type DomTurndown = Omit<TurndownService, "turndown"> & { turndown(node: DomElement): string };
const turndown = loadOnce(
  () => requireOwn("turndown") as new (options?: TurndownService.Options) => DomTurndown
);

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/** A relative URL resolved against the page URL; unchanged when absolute or unresolvable. */
export function resolveAgainst(
  url: string | undefined,
  baseUrl: string | undefined
): string | undefined {
  if (!url || !baseUrl || URL_SCHEME_RE.test(url) || url.startsWith("#")) return url;
  try {
    return new URL(url, baseUrl).toString();
  } catch (error) {
    noteSuppressedError("html-markdown-writer.resolveAgainst", error, "probe");
    return url;
  }
}

/** The slice of the DOM used here; the runtime compiles without the DOM lib. */
export interface DomElement {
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

/** linkedom's and Turndown's nodes are typed for the DOM lib this package compiles without; `Dom` and `DomElement` are what they are used as. */
function domElement(node: unknown): DomElement {
  return node as DomElement;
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

export function createService(baseUrl: string | undefined): DomTurndown {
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
