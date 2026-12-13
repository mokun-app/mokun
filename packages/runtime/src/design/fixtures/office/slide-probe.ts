/**
 * Test helpers over the HTML a slide conversion writes: find an element by its
 * `data-name` and read its tag, attributes, style declarations and inner markup.
 */

export interface Probed {
  tag: string;
  attrs: string;
  style: Record<string, string>;
  inner: string;
  px: (property: string) => number;
}

function declarations(style: string): Record<string, string> {
  const found: Record<string, string> = {};
  let depth = 0;
  let quote = "";
  let start = 0;
  const flush = (end: number) => {
    const piece = style.slice(start, end);
    const colon = piece.indexOf(":");
    if (colon > 0) found[piece.slice(0, colon).trim()] = piece.slice(colon + 1).trim();
  };
  for (let i = 0; i < style.length; i += 1) {
    const char = style[i]!;
    if (quote) quote = char === quote ? "" : quote;
    else if (char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === ";" && depth === 0) {
      flush(i);
      start = i + 1;
    }
  }
  flush(style.length);
  return found;
}

/** The element that carries `data-name="name"`; its inner markup runs to the matching end tag. */
export function probe(html: string, name: string): Probed {
  const open = new RegExp(`<(\\w+)([^>]*\\bdata-name="${name}"[^>]*)>`).exec(html);
  if (!open) throw new Error(`no element named ${name} in ${html.slice(0, 400)}`);
  const [whole, tag = "", attrs = ""] = open;
  let depth = 1;
  const scan = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  scan.lastIndex = open.index + whole.length;
  let inner = "";
  for (let hit = scan.exec(html); hit; hit = scan.exec(html)) {
    depth += hit[1] ? -1 : hit[0].endsWith("/>") ? 0 : 1;
    if (depth === 0) {
      inner = html.slice(open.index + whole.length, hit.index);
      break;
    }
  }
  const style = declarations(/\bstyle="([^"]*)"/.exec(attrs)?.[1] ?? "");
  return {
    tag,
    attrs,
    style,
    inner,
    px: (property) => Number.parseFloat(style[property] ?? "NaN")
  };
}

/** All values of an attribute across a snippet, in order. */
export const attributeValues = (html: string, attribute: string): string[] =>
  [...html.matchAll(new RegExp(`\\b${attribute}="([^"]*)"`, "g"))].map((match) => match[1]!);
