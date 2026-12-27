/**
 * Reading one construct of HTML source by offset: a start tag, a comment or
 * declaration, and the end of raw-text and template content.
 */

export const isLetter = (char: string | undefined): boolean =>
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
export function skipDeclaration(html: string, at: number): number | null {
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
export function findRawEnd(html: string, tag: string, from: number): number {
  const closing = /<\/([a-z]+)(?![^\s/>])/gi;
  closing.lastIndex = from;
  for (let m = closing.exec(html); m; m = closing.exec(html)) {
    if (m[1]!.toLowerCase() === tag) return m.index;
  }
  return html.length;
}

/** Offset of the end tag that closes the `<template>` whose content begins at `from`, nested templates included. */
export function findTemplateEnd(html: string, from: number): number {
  const edge = /<(\/?)template(?![^\s/>])/gi;
  edge.lastIndex = from;
  let depth = 1;
  for (let m = edge.exec(html); m; m = edge.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return html.length;
}
