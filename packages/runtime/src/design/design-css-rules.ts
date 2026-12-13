/**
 * Reading a stylesheet structurally: a tree of blocks and declarations that
 * remember their source offsets, the style rules with their selector list and
 * body, and a body's declarations. The one owner of the mechanics (comments,
 * quotes, parentheses, nested blocks) for the readers of a page's CSS
 * (`design-tokens.ts`, `design-page-kit-mask-icons.ts`, the slot fill of
 * `tools/workspace-write/slot-fill.ts`) and for the design-pack stager
 * (`scripts/design-pack-css.mjs`, which loads this file as plain Node; keep
 * it free of imports and of syntax that type stripping cannot erase).
 */

export interface StyleRule {
  /** The selector list, split at the commas outside quotes and parentheses, trimmed. */
  selectors: string[];
  body: string;
  /** Set for a rule inside an `@layer` block: any unlayered rule beats it, whatever the order. */
  layered?: true;
}

/** Index after the string starting at `at`. */
export function skipString(text: string, at: number): number {
  const quote = text.charAt(at);
  let i = at + 1;
  while (i < text.length && text.charAt(i) !== quote) i += text.charAt(i) === "\\" ? 2 : 1;
  return i + 1;
}

/** The index of the first of `stops` in [from, to) at nesting depth 0, outside strings and comments, or `to`. */
export function findTop(text: string, from: number, to: number, stops = ";{}"): number {
  let depth = 0;
  for (let i = from; i < to; i++) {
    const c = text.charAt(i);
    if (c === "/" && text.charAt(i + 1) === "*") i = text.indexOf("*/", i + 2) + 1 || to;
    else if (c === '"' || c === "'") i = skipString(text, i) - 1;
    else if (c === "\\") i++;
    else if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && depth > 0) depth--;
    else if (depth === 0 && stops.includes(c)) return i;
  }
  return to;
}

/** Index of the `}` closing the `{` at `open`, or `to`. */
function matchBrace(text: string, open: number, to: number): number {
  let depth = 0;
  for (let i = findTop(text, open, to, "{}"); i < to; i = findTop(text, i + 1, to, "{}")) {
    depth += text.charAt(i) === "{" ? 1 : -1;
    if (depth === 0) return i;
  }
  return to;
}

function skipTrivia(text: string, from: number, to: number): number {
  let i = from;
  while (i < to) {
    if (/\s/.test(text.charAt(i))) i++;
    else if (text.charAt(i) === "/" && text.charAt(i + 1) === "*")
      i = text.indexOf("*/", i + 2) + 2 || to;
    else break;
  }
  return i;
}

/** `prelude { … }`: a style rule or an at-rule block. `end` is exclusive and past the closing brace. */
export interface CssBlock {
  kind: "block";
  prelude: string;
  start: number;
  end: number;
  bodyStart: number;
  bodyEnd: number;
  items: CssItem[];
}
/** `name: value`; `end` is before its `;`, and `!important` is not part of the value. */
export interface CssDeclaration {
  kind: "declaration";
  name: string;
  valueStart: number;
  valueEnd: number;
  start: number;
  end: number;
}
/** A statement without a value or block, such as `@import …`. */
export interface CssStatement {
  kind: "statement";
  start: number;
  end: number;
}
export type CssItem = CssBlock | CssDeclaration | CssStatement;

function declarationAt(text: string, start: number, end: number): CssDeclaration | CssStatement {
  const colon = findTop(text, start, end, ":");
  if (colon >= end) return { kind: "statement", start, end };
  const name = text.slice(start, colon).trim();
  const valueStart = skipTrivia(text, colon + 1, end);
  let valueEnd = end;
  while (valueEnd > valueStart && /\s/.test(text.charAt(valueEnd - 1))) valueEnd--;
  const important = /\s*!\s*important$/i.exec(text.slice(valueStart, valueEnd));
  if (important) valueEnd -= important[0].length;
  return { kind: "declaration", name, valueStart, valueEnd, start, end };
}

/**
 * The items of the CSS in [from, to). Comments, strings and `url(…)` never end a statement, and
 * parentheses and brackets keep their `;`, `,` and `{` to themselves.
 */
export function parseCss(text: string, from = 0, to = text.length): CssItem[] {
  const items: CssItem[] = [];
  for (let i = skipTrivia(text, from, to); i < to; i = skipTrivia(text, i, to)) {
    const stop = findTop(text, i, to);
    if (stop < to && text.charAt(stop) === "}") {
      i = stop + 1;
    } else if (stop < to && text.charAt(stop) === "{") {
      const close = matchBrace(text, stop, to);
      items.push({
        kind: "block",
        prelude: text.slice(i, stop).trim(),
        start: i,
        end: Math.min(close + 1, to),
        bodyStart: stop + 1,
        bodyEnd: close,
        items: parseCss(text, stop + 1, close)
      });
      i = close + 1;
    } else {
      items.push(
        text.charAt(i) === "@"
          ? { kind: "statement", start: i, end: stop }
          : declarationAt(text, i, stop)
      );
      i = stop + 1;
    }
  }
  return items;
}

/** The pieces of `text` between the `stop` characters at nesting depth 0 (untrimmed, empty ones kept). */
function splitAt(text: string, stop: string): string[] {
  const pieces: string[] = [];
  let from = 0;
  for (
    let at = findTop(text, 0, text.length, stop);
    ;
    at = findTop(text, from, text.length, stop)
  ) {
    pieces.push(text.slice(from, at));
    if (at >= text.length) return pieces;
    from = at + 1;
  }
}

/** Comma-separated parts of a value or selector list at nesting depth 0, trimmed. */
export const splitTopLevel = (value: string): string[] =>
  splitAt(value, ",")
    .map((part) => part.trim())
    .filter(Boolean);

/** Declarations split at the `;` outside quotes, comments and parentheses. */
export const declarationsOf = (body: string): string[] => splitAt(body, ";");

/** A `url(...)` token of a declaration value: the file it names and where the token sits. */
export interface UrlToken {
  file: string;
  /** Offsets of the whole token, `url(` to `)`. */
  start: number;
  end: number;
  /** The quote the file is written in; empty for a bare one. */
  quote: '"' | "'" | "";
}

const MASK_PROPERTIES: ReadonlySet<string> = new Set([
  "mask",
  "mask-image",
  "-webkit-mask",
  "-webkit-mask-image"
]);
const URL_TOKEN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi;

/** The url tokens of each mask declaration (`mask`, `mask-image`, either prefixed) of a declaration list, in order; offsets are into `body`. */
export function maskUrlTokens(body: string): UrlToken[][] {
  const declarations: UrlToken[][] = [];
  let at = 0;
  for (const declaration of declarationsOf(body)) {
    const colon = declaration.indexOf(":");
    if (colon >= 0 && MASK_PROPERTIES.has(declaration.slice(0, colon).trim().toLowerCase())) {
      declarations.push(
        [...declaration.slice(colon + 1).matchAll(URL_TOKEN)].map((token) => {
          const start = at + colon + 1 + token.index;
          const quote = token[1] !== undefined ? '"' : token[2] !== undefined ? "'" : "";
          return {
            file: token[1] ?? token[2] ?? token[3] ?? "",
            start,
            end: start + token[0].length,
            quote
          };
        })
      );
    }
    at += declaration.length + 1;
  }
  return declarations;
}

/** A `url(...)` token for `file`, quoted like the one it replaces (a bare one stays bare while the file allows it). */
export function cssUrl(file: string, quote: UrlToken["quote"]): string {
  if (quote === "" && /^[^\s()"'\\]*$/.test(file)) return `url(${file})`;
  const mark = quote || "'";
  const escaped = file.replace(/\\/g, "\\$&").split(mark).join(`\\${mark}`).replace(/\n/g, "\\a ");
  return `url(${mark}${escaped}${mark})`;
}

/**
 * The style rules of a stylesheet, comments removed. A block whose prelude
 * `descendInto` accepts (an at-rule such as `@layer` or `@media`) is entered;
 * any other at-rule is skipped.
 */
export function styleRules(css: string, descendInto: (prelude: string) => boolean): StyleRule[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const collect = (items: CssItem[], layered: boolean): StyleRule[] =>
    items.flatMap((item) => {
      if (item.kind !== "block") return [];
      if (descendInto(item.prelude)) {
        return collect(item.items, layered || /^@layer\b/i.test(item.prelude));
      }
      if (item.prelude.startsWith("@")) return [];
      const body = source.slice(item.bodyStart, item.bodyEnd);
      const selectors = splitTopLevel(item.prelude);
      return [layered ? { selectors, body, layered: true as const } : { selectors, body }];
    });
  return collect(parseCss(source), false);
}
