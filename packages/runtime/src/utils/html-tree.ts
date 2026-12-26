/**
 * A lightweight element tree of an HTML source that keeps source offsets, so
 * a picked element's selector can be turned into the exact text range of the
 * page file (design edits write there, never next to a look-alike). It
 * follows the parsing rules a browser applies to hand-written and generated
 * pages — implied `html` / `head` / `body` / `tbody`, void and raw-text
 * elements, optional end tags of `p` / `li` / `dt` / `dd` / table parts — so
 * positional selectors (`nth-of-type`) count what the browser counts. It is
 * not a validating parser; a selector it cannot place leads to the caller's
 * fallback, never to a guess.
 */

export interface HtmlElement {
  kind: "element";
  tag: string;
  attrs: Map<string, string>;
  parent: HtmlElement | null;
  children: HtmlChild[];
  /** Offset of `<`; for an element the source does not write (implied), the offset it appears at. */
  start: number;
  /** Offset after the start tag's `>` (the content begins here). */
  contentStart: number;
  /** Offset of the end tag's `<` (the content ends here). */
  contentEnd: number;
}

export interface HtmlText {
  kind: "text";
  parent: HtmlElement;
  start: number;
  end: number;
}

export type HtmlChild = HtmlElement | HtmlText;

export const VOID_TAGS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

/** Elements whose content is text up to their own end tag (not markup). */
export const RAW_TEXT_TAGS = new Set(["script", "style"]);
const RCDATA_TAGS = new Set(["textarea", "title"]);

const HEAD_TAGS = new Set(["title", "meta", "link", "style", "script", "base", "template"]);

/** A start tag of these closes an open `p` of the same scope. */
const CLOSES_P = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "details",
  "div",
  "dl",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "li",
  "dd",
  "dt",
  "main",
  "menu",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "ul"
]);

const SCOPE_BOUNDARY = new Set([
  "html",
  "body",
  "button",
  "table",
  "td",
  "th",
  "caption",
  "template",
  "object",
  "marquee",
  "svg",
  "math"
]);

const TABLE_PARTS = ["thead", "tbody", "tfoot", "tr", "td", "th"];
const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];

class TreeBuilder {
  readonly root: HtmlElement = newElement("#document", new Map(), null, 0, 0);
  private readonly stack: HtmlElement[] = [this.root];
  private html: HtmlElement | null = null;
  private head: HtmlElement | null = null;
  private body: HtmlElement | null = null;
  private headClosed = false;

  private top(): HtmlElement {
    return this.stack[this.stack.length - 1]!;
  }

  private push(el: HtmlElement): void {
    this.top().children.push(el);
    el.parent = this.top();
    this.stack.push(el);
  }

  /** `written` is the `<html>` start tag itself: its attributes and the offset after it. */
  private ensureHtml(at: number, written?: { attrs: Map<string, string>; end: number }): void {
    if (this.html) return;
    this.html = newElement(
      "html",
      written?.attrs ?? new Map<string, string>(),
      null,
      at,
      written?.end ?? at
    );
    this.push(this.html);
  }

  private closeHead(at: number): void {
    this.headClosed = true;
    const index = this.head ? this.stack.indexOf(this.head) : -1;
    if (index > 0) this.popThrough(index, at);
  }

  private ensureBody(at: number): void {
    if (this.body) return;
    this.ensureHtml(at);
    if (this.head && !this.headClosed) this.closeHead(at);
    this.body = newElement("body", new Map(), null, at, at);
    this.push(this.body);
  }

  private popThrough(index: number, at: number): void {
    for (let i = this.stack.length - 1; i >= index; i -= 1) {
      const el = this.stack[i]!;
      if (el.contentEnd === -1) el.contentEnd = at;
    }
    this.stack.length = index;
  }

  /** Close the outermost open `tags` element below the boundary, with everything inside it. */
  private closeOpen(tags: readonly string[], stop: ReadonlySet<string>, at: number): void {
    let outermost = -1;
    for (let i = this.stack.length - 1; i > 0; i -= 1) {
      const tag = this.stack[i]!.tag;
      if (tags.includes(tag)) outermost = i;
      else if (stop.has(tag)) break;
    }
    if (outermost > 0) this.popThrough(outermost, at);
  }

  private applyImpliedEnd(tag: string, at: number): void {
    if (CLOSES_P.has(tag)) this.closeOpen(["p"], SCOPE_BOUNDARY, at);
    if (tag === "li") this.closeOpen(["li"], new Set(["ul", "ol", "menu", ...SCOPE_BOUNDARY]), at);
    if (tag === "dd" || tag === "dt") {
      this.closeOpen(["dd", "dt"], new Set(["dl", ...SCOPE_BOUNDARY]), at);
    }
    if (HEADINGS.includes(tag) && HEADINGS.includes(this.top().tag)) {
      this.popThrough(this.stack.length - 1, at);
    }
    if (tag === "option" || tag === "optgroup") {
      this.closeOpen(["option"], new Set(["select", "datalist"]), at);
    }
    if (tag === "td" || tag === "th") this.closeOpen(["td", "th"], new Set(["tr", "table"]), at);
    if (tag === "tr")
      this.closeOpen(["tr", "td", "th"], new Set(["table", "thead", "tbody", "tfoot"]), at);
    if (tag === "thead" || tag === "tbody" || tag === "tfoot") {
      this.closeOpen(TABLE_PARTS, new Set(["table"]), at);
    }
  }

  private placeStart(tag: string, at: number): void {
    if (!this.body && HEAD_TAGS.has(tag) && !this.headClosed) {
      this.ensureHtml(at);
      if (!this.head) {
        this.head = newElement("head", new Map(), null, at, at);
        this.push(this.head);
      }
      return;
    }
    this.ensureBody(at);
  }

  startTag(
    tag: string,
    attrs: Map<string, string>,
    start: number,
    contentStart: number,
    selfClosing: boolean
  ): HtmlElement | null {
    if (tag === "html") {
      this.ensureHtml(start, { attrs, end: contentStart });
      return null;
    }
    if (tag === "head") {
      this.ensureHtml(start);
      if (!this.head && !this.body) {
        this.head = newElement("head", attrs, null, start, contentStart);
        this.push(this.head);
      }
      return null;
    }
    if (tag === "body") {
      this.ensureHtml(start);
      if (this.head && !this.headClosed) this.closeHead(start);
      if (!this.body) {
        this.body = newElement("body", attrs, null, start, contentStart);
        this.push(this.body);
      }
      return null;
    }
    this.placeStart(tag, start);
    this.applyImpliedEnd(tag, start);
    if (tag === "tr" && this.top().tag === "table") {
      this.push(newElement("tbody", new Map(), null, start, start));
    }
    const el = newElement(tag, attrs, null, start, contentStart);
    this.push(el);
    const closed = VOID_TAGS.has(tag) || (selfClosing && this.inForeign());
    if (closed) {
      el.contentEnd = contentStart;
      this.stack.pop();
    }
    return closed ? null : el;
  }

  private inForeign(): boolean {
    return this.stack.some((el) => el.tag === "svg" || el.tag === "math");
  }

  endTag(tag: string, start: number): void {
    if (tag === "head") {
      if (this.head && !this.headClosed) this.closeHead(start);
      return;
    }
    if (tag === "body" || tag === "html") return;
    for (let i = this.stack.length - 1; i > 0; i -= 1) {
      const open = this.stack[i]!.tag;
      if (open === tag) return this.popThrough(i, start);
      if (open === "html" || open === "body" || open === "head") return;
    }
  }

  text(start: number, end: number, blank: boolean): void {
    if (blank && !this.body) return;
    if (!this.body) this.ensureBody(start);
    this.top().children.push({ kind: "text", parent: this.top(), start, end });
  }

  /** Content the tree does not model: raw text keeps one text child, a template keeps none. */
  rawText(el: HtmlElement, start: number, end: number, keepText = true): void {
    if (keepText && end > start) el.children.push({ kind: "text", parent: el, start, end });
    el.contentEnd = end;
  }

  finish(sourceLength: number): HtmlElement {
    for (const el of this.stack) if (el.contentEnd === -1) el.contentEnd = sourceLength;
    return this.root;
  }

  popRaw(): void {
    this.stack.pop();
  }
}

function newElement(
  tag: string,
  attrs: Map<string, string>,
  parent: HtmlElement | null,
  start: number,
  contentStart: number
): HtmlElement {
  return { kind: "element", tag, attrs, parent, children: [], start, contentStart, contentEnd: -1 };
}

const isLetter = (char: string | undefined): boolean =>
  char !== undefined && /^[A-Za-z]$/.test(char);

/** One attribute as the source writes it: the name in its own case, no value for a bare name. */
export interface StartTagAttribute {
  name: string;
  value: string | null;
  /** Offsets of a quoted value's text between its quotes; null for a bare or unquoted value. */
  valueRange: readonly [number, number] | null;
}

interface StartTag {
  tag: string;
  attrs: Map<string, string>;
  /** Every attribute in source order, repeated names included. */
  list: StartTagAttribute[];
  end: number;
  selfClosing: boolean;
}

/** The start tag that opens at `at` (`<`): its name, attributes and the offset after its `>`. */
export function scanStartTag(html: string, at: number): StartTag {
  let i = at + 1;
  while (i < html.length && !/[\s/>]/.test(html[i]!)) i += 1;
  const tag = html.slice(at + 1, i).toLowerCase();
  const attrs = new Map<string, string>();
  const list: StartTagAttribute[] = [];
  let selfClosing = false;
  while (i < html.length) {
    while (i < html.length && /\s/.test(html[i]!)) i += 1;
    const char = html[i];
    if (char === ">") return { tag, attrs, list, end: i + 1, selfClosing };
    if (char === "/") {
      selfClosing = html[i + 1] === ">";
      i += 1;
      continue;
    }
    selfClosing = false;
    const nameStart = i;
    while (i < html.length && !/[\s=/>]/.test(html[i]!)) i += 1;
    const written = html.slice(nameStart, i);
    while (i < html.length && /\s/.test(html[i]!)) i += 1;
    let value: string | null = null;
    let valueRange: readonly [number, number] | null = null;
    if (html[i] === "=") {
      i += 1;
      while (i < html.length && /\s/.test(html[i]!)) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        value = html.slice(i + 1, close === -1 ? html.length : close);
        if (close !== -1) valueRange = [i + 1, close];
        i = close === -1 ? html.length : close + 1;
      } else {
        const valueStart = i;
        while (i < html.length && !/[\s>]/.test(html[i]!)) i += 1;
        value = html.slice(valueStart, i);
      }
    }
    if (written) {
      list.push({ name: written, value, valueRange });
      const name = written.toLowerCase();
      if (!attrs.has(name)) attrs.set(name, value ?? "");
    }
  }
  return { tag, attrs, list, end: html.length, selfClosing: false };
}

/** Offset after the construct that opens at `at` (`<!--`, `<!…>`, `<?…>`), or null for markup. */
function skipDeclaration(html: string, at: number): number | null {
  if (html.startsWith("<!--", at)) {
    const close = html.indexOf("-->", at + 4);
    return close === -1 ? html.length : close + 3;
  }
  if (html[at + 1] === "!" || html[at + 1] === "?") {
    const close = html.indexOf(">", at + 2);
    return close === -1 ? html.length : close + 1;
  }
  return null;
}

/** Offset of the end tag that closes a raw-text element; searched in the source itself, since lowercasing it can change its length. */
function findRawEnd(html: string, tag: string, from: number): number {
  const closing = new RegExp(`</${tag}(?![^\\s/>])`, "gi");
  closing.lastIndex = from;
  return closing.exec(html)?.index ?? html.length;
}

/** Offset of the end tag that closes the `<template>` whose content begins at `from`, nested templates included. */
function findTemplateEnd(html: string, from: number): number {
  const edge = /<(\/?)template(?![^\s/>])/gi;
  edge.lastIndex = from;
  let depth = 1;
  for (let m = edge.exec(html); m; m = edge.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return html.length;
}

export function parseHtmlTree(html: string): HtmlElement {
  const builder = new TreeBuilder();
  let at = 0;
  let textStart = 0;
  const flush = (end: number): void => {
    if (end > textStart) builder.text(textStart, end, html.slice(textStart, end).trim() === "");
  };
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt === -1) break;
    at = lt;
    const skipped = skipDeclaration(html, at);
    if (skipped !== null) {
      flush(at);
      at = textStart = skipped;
    } else if (html[at + 1] === "/" && isLetter(html[at + 2])) {
      flush(at);
      const close = html.indexOf(">", at + 2);
      const end = close === -1 ? html.length : close + 1;
      const tag = html
        .slice(at + 2, close === -1 ? html.length : close)
        .match(/^[A-Za-z][^\s/>]*/)?.[0];
      if (tag) builder.endTag(tag.toLowerCase(), at);
      at = textStart = end;
    } else if (isLetter(html[at + 1])) {
      flush(at);
      const tag = scanStartTag(html, at);
      const el = builder.startTag(tag.tag, tag.attrs, at, tag.end, tag.selfClosing);
      at = textStart = tag.end;
      if (el && (RAW_TEXT_TAGS.has(el.tag) || RCDATA_TAGS.has(el.tag) || el.tag === "template")) {
        const inert = el.tag === "template";
        const end = inert ? findTemplateEnd(html, at) : findRawEnd(html, el.tag, at);
        builder.rawText(el, at, end, !inert);
        builder.popRaw();
        at = textStart = end;
      }
    } else {
      at += 1;
    }
  }
  flush(html.length);
  return builder.finish(html.length);
}

/** The `html`, `head` and `body` elements of a document, written or implied; null where the source has none. */
export function documentParts(html: string): {
  html: HtmlElement | null;
  head: HtmlElement | null;
  body: HtmlElement | null;
} {
  const root = parseHtmlTree(html);
  const page = root.children.find((child): child is HtmlElement => child.kind === "element");
  const named = (tag: string): HtmlElement | null =>
    page?.children.find((c): c is HtmlElement => c.kind === "element" && c.tag === tag) ?? null;
  return { html: page ?? null, head: named("head"), body: named("body") };
}

const COMPLETE_PAGE = /<\/html>\s*$/i;

/** A page whose last tag is `</html>`; a chunked write is still open before that. */
export const isCompleteHtmlPage = (html: string): boolean => COMPLETE_PAGE.test(html);
