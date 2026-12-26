import {
  parseHtmlTree,
  RAW_TEXT_TAGS,
  type HtmlChild,
  type HtmlElement
} from "../utils/html-tree.js";
import {
  hard,
  layoutPieces,
  startTagPieces,
  text,
  textPieces,
  type Piece
} from "./design-html-format-pieces.js";

/**
 * Readable HTML and SVG markup: one element per line, children indented by two
 * spaces, no line longer than `FORMAT_LINE_BOUND` where the markup allows a
 * break. Rendering never changes: whitespace is added only where the browser
 * ignores it (between the children of a flex / grid / table box or of svg
 * shapes, between blocks of a collapsing context, at the edges of a block), a
 * run of inline content stays contiguous, and a preserved-whitespace context
 * (`pre`, `white-space: pre-wrap`) is broken only inside start tags (between
 * attributes, after a declaration of a `style`, between path commands). A
 * result whose element tree differs from the source's is discarded and the
 * source returned.
 *
 * An element marked `data-slot` is the anchor an edit of a copy targets: its
 * text follows the start tag's `>` on the same line and is never wrapped, so
 * `data-slot="t3">old text` is one string.
 */

export { FORMAT_LINE_BOUND } from "./design-html-format-pieces.js";

type Item =
  | { kind: "element"; el: HtmlElement }
  | { kind: "text"; text: string; blank: boolean }
  | { kind: "opaque"; text: string };

/** What an element's content inherits: whether whitespace is preserved and which kind of svg content it is in. */
interface Env {
  preserve: boolean;
  foreign: "html" | "shapes" | "text";
  /** Inside a `data-slot` element: text is written as it stands, never wrapped. */
  slotted: boolean;
}

interface Ctx {
  source: string;
  out: Piece[];
}

const SLOT_MARK = "data-slot";
const BLOCK_TAGS: ReadonlySet<string> = new Set(
  "#document html body head address article aside blockquote caption center colgroup col dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary table tbody td tfoot th thead tr ul foreignobject script style template title meta link".split(
    " "
  )
);
const TABLE_TAGS: ReadonlySet<string> = new Set([
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "colgroup"
]);
const SVG_TEXT_TAGS: ReadonlySet<string> = new Set(["text", "tspan", "textpath", "tref"]);
const PRESERVING_TAGS: ReadonlySet<string> = new Set(["pre", "textarea", "listing", "xmp"]);
/** Elements whose content is kept byte for byte. */
const VERBATIM_TAGS: ReadonlySet<string> = new Set([
  ...RAW_TEXT_TAGS,
  "textarea",
  "title",
  "template"
]);

/** The last value an element's inline `style` declares for `property`, lowercased. */
function declared(el: HtmlElement, property: string): string | undefined {
  const pattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*)`, "gi");
  let found: string | undefined;
  for (const match of (el.attrs.get("style") ?? "").matchAll(pattern)) {
    found = match[1]!.trim().toLowerCase();
  }
  return found;
}

function childEnv(el: HtmlElement, env: Env): Env {
  const space = declared(el, "white-space")?.split(/\s+/)[0];
  const xmlSpace = el.attrs.get("xml:space");
  const preserve =
    PRESERVING_TAGS.has(el.tag) ||
    xmlSpace === "preserve" ||
    (space !== undefined && /^(pre|pre-wrap|pre-line|break-spaces)$/.test(space)) ||
    (env.preserve && space !== "normal" && space !== "nowrap" && xmlSpace !== "default");
  const foreign =
    el.tag === "svg"
      ? "shapes"
      : el.tag === "foreignobject"
        ? "html"
        : SVG_TEXT_TAGS.has(el.tag) && env.foreign !== "html"
          ? "text"
          : env.foreign;
  return { preserve, foreign, slotted: env.slotted || el.attrs.has(SLOT_MARK) };
}

/** Whitespace between the children of this element is not rendered, whatever `white-space` says. */
function ignoresSpace(el: HtmlElement, env: Env): boolean {
  const display = declared(el, "display") ?? "";
  return (
    TABLE_TAGS.has(el.tag) ||
    el.tag === "svg" ||
    (env.foreign === "shapes" && el.tag !== "foreignobject" && !SVG_TEXT_TAGS.has(el.tag)) ||
    /^(inline-)?(flex|grid)$/.test(display)
  );
}

/** Is the element a block-level box in its parent (whitespace around it is not content)? */
function blockish(el: HtmlElement, parent: HtmlElement, parentEnv: Env): boolean {
  if (ignoresSpace(parent, parentEnv)) return true;
  const position = declared(el, "position");
  const float = declared(el, "float");
  if (position === "absolute" || position === "fixed" || float === "left" || float === "right") {
    return true;
  }
  const display = declared(el, "display");
  if (display !== undefined) return display === "none" || !/^(inline|contents)/.test(display);
  return BLOCK_TAGS.has(el.tag);
}

/** A block container whose own edges collapse whitespace. */
function blockContainer(el: HtmlElement): boolean {
  const display = declared(el, "display");
  return display === undefined ? BLOCK_TAGS.has(el.tag) : !/^(inline|contents|none)/.test(display);
}

const isImplied = (el: HtmlElement): boolean => el.contentStart === el.start;

const isElementItem = (item: Item): item is Extract<Item, { kind: "element" }> =>
  item.kind === "element";
const isBlank = (item: Item): boolean => item.kind === "text" && item.blank;

/** Offset after the element's end tag, or null when the source writes none. */
function endTagOf(source: string, el: HtmlElement): { end: number; name: string } | null {
  const at = el.contentEnd;
  const written = source.slice(at, at + 2 + el.tag.length);
  if (
    written.toLowerCase() !== `</${el.tag}` ||
    /[^\s/>]/.test(source[at + written.length] ?? ">")
  ) {
    return null;
  }
  const close = source.indexOf(">", at);
  return { end: close === -1 ? source.length : close + 1, name: written.slice(2) };
}

/**
 * The element's content in source order: its children (the parser's implied
 * wrappers looked through) and, between them, what the tree does not model
 * (comments, declarations, end tags it ignored) as opaque text.
 */
function contentItems(source: string, el: HtmlElement): Item[] {
  const items: Item[] = [];
  let cursor = el.contentStart;
  const skipped = (to: number): void => {
    const gap = source.slice(cursor, to).trim();
    if (gap !== "") items.push({ kind: "opaque", text: gap });
  };
  const visit = (children: readonly HtmlChild[]): void => {
    for (const child of children) {
      if (child.kind === "element" && isImplied(child)) {
        visit(child.children);
        continue;
      }
      skipped(child.start);
      if (child.kind === "text") {
        const content = source.slice(child.start, child.end);
        items.push({ kind: "text", text: content, blank: content.trim() === "" });
        cursor = child.end;
      } else {
        items.push({ kind: "element", el: child });
        cursor = endTagOf(source, child)?.end ?? child.contentEnd;
      }
    }
  };
  visit(el.children);
  skipped(el.contentEnd);
  return items;
}

type Mode = "block" | "lines" | "tight";

/** How an element's content is laid out: a line per child, its run of inline content on its own lines, or contiguous. */
function chooseMode(el: HtmlElement, env: Env, inner: Env, items: readonly Item[]): Mode {
  const children = items.filter(isElementItem);
  if (children.length === 0) return "tight";
  if (items.every((item) => item.kind !== "text" || item.blank)) {
    const blocks = children.every((child) => blockish(child.el, el, env));
    if (ignoresSpace(el, env) || (!inner.preserve && blocks)) return "block";
  }
  return !inner.preserve && blockContainer(el) && inner.foreign !== "text" ? "lines" : "tight";
}

function printRun(ctx: Ctx, items: readonly Item[], depth: number, env: Env): void {
  for (const item of items) {
    if (item.kind === "element") printElement(ctx, item.el, depth, env);
    else if (item.kind === "text") {
      ctx.out.push(...textPieces(item.text, !env.preserve && !env.slotted, depth + 1));
    } else ctx.out.push(text(item.text));
  }
}

function printContent(ctx: Ctx, el: HtmlElement, depth: number, env: Env, closes: boolean): void {
  const items = contentItems(ctx.source, el);
  const inner = childEnv(el, env);
  const mode = chooseMode(el, env, inner, items);
  if (mode === "tight") return printRun(ctx, items, depth + 1, inner);
  if (mode === "block") {
    for (const item of items.filter((entry) => !isBlank(entry))) {
      ctx.out.push(hard(depth + 1));
      printRun(ctx, [item], depth + 1, inner);
    }
  } else {
    const start = items.findIndex((item) => !isBlank(item));
    const end = items.findLastIndex((item) => !isBlank(item));
    if (!el.attrs.has(SLOT_MARK)) ctx.out.push(hard(depth + 1));
    printRun(ctx, items.slice(start, end + 1), depth + 1, inner);
  }
  if (closes) ctx.out.push(hard(depth));
}

function printElement(ctx: Ctx, el: HtmlElement, depth: number, env: Env): void {
  const { source } = ctx;
  ctx.out.push(...startTagPieces(source, el.start, depth));
  const end = endTagOf(source, el);
  if (VERBATIM_TAGS.has(el.tag)) ctx.out.push(text(source.slice(el.contentStart, el.contentEnd)));
  else printContent(ctx, el, depth, env, end !== null);
  if (end) ctx.out.push(text(`</${end.name}>`));
}

/** The element tree as comparable lines: tags, attributes (whitespace of geometry and style ignored), text with collapsed whitespace. */
function signature(markup: string): string[] {
  const lines: string[] = [];
  const visit = (el: HtmlElement): void => {
    for (const child of el.children) {
      if (child.kind === "text") {
        const content = markup.slice(child.start, child.end).replace(/\s+/g, " ").trim();
        if (content) lines.push(`#${content}`);
        continue;
      }
      const attrs = [...child.attrs].map(([key, value]) =>
        /^(style|d|points)$/.test(key) ? `${key}=${value.replace(/\s+/g, "")}` : `${key}=${value}`
      );
      lines.push(`<${child.tag} ${attrs.join(" ")}`);
      visit(child);
      lines.push(">");
    }
  };
  visit(parseHtmlTree(markup));
  return lines;
}

/**
 * The markup formatted for reading (see the module comment). Markup the
 * formatter cannot lay out without changing its tree comes back unchanged.
 */
export function formatHtml(source: string): string {
  const ctx: Ctx = { source, out: [] };
  printContent(
    ctx,
    parseHtmlTree(source),
    -1,
    { preserve: false, foreign: "html", slotted: false },
    false
  );
  const formatted = layoutPieces(ctx.out);
  const before = signature(source);
  const after = signature(formatted);
  return before.length === after.length && before.every((line, at) => line === after[at])
    ? formatted
    : source;
}
