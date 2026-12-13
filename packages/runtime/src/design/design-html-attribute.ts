/**
 * Attributes of a page's `<html>` start tag, read and written in the source
 * (Tweaks that set a data attribute for the page's CSS). Only that tag's text
 * changes; a page whose source writes no `<html>` tag gets one.
 */

import { DESIGN_TWEAK_ATTRIBUTE_PATTERN } from "./design-edit-properties.js";
import { parseHtmlTree, type HtmlElement } from "./design-html-tree.js";

function htmlElement(source: string): HtmlElement | null {
  const root = parseHtmlTree(source);
  return root.children.find((child): child is HtmlElement => child.kind === "element") ?? null;
}

export function readRootAttributes(source: string): Map<string, string> {
  return htmlElement(source)?.attrs ?? new Map<string, string>();
}

/** Attribute spans of a start tag's text, in order, quoted values taken whole. */
function attributeSpans(
  tag: string,
  tagName: string
): Array<{ name: string; start: number; end: number }> {
  const spans: Array<{ name: string; start: number; end: number }> = [];
  const pattern = /\s+([^\s=/>"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
  pattern.lastIndex = tagName.length + 1;
  for (let match = pattern.exec(tag); match; match = pattern.exec(tag)) {
    spans.push({ name: match[1]!.toLowerCase(), start: match.index, end: pattern.lastIndex });
  }
  return spans;
}

/** A start tag's text with `name="value"` set, or `name` removed when `value` is null; the value is written as given. */
export function rewriteStartTag(
  tag: string,
  tagName: string,
  name: string,
  value: string | null
): string {
  const existing = attributeSpans(tag, tagName).find((span) => span.name === name);
  if (existing) {
    const replacement = value === null ? "" : ` ${name}="${value}"`;
    return tag.slice(0, existing.start) + replacement + tag.slice(existing.end);
  }
  if (value === null) return tag;
  const close = tag.endsWith("/>") ? tag.length - 2 : tag.length - 1;
  return `${tag.slice(0, close)} ${name}="${value}"${tag.slice(close)}`;
}

/**
 * `source` with `<html name="value">` set, or `name` removed when `value` is
 * null. `name` is a tweak attribute and `value` identifier text — nothing here
 * escapes them.
 */
export function setRootAttribute(source: string, name: string, value: string | null): string {
  if (!DESIGN_TWEAK_ATTRIBUTE_PATTERN.test(name)) return source;
  const html = htmlElement(source);
  const written = html !== null && html.contentStart > html.start;
  if (!written) {
    if (value === null) return source;
    const at = html?.start ?? 0;
    return `${source.slice(0, at)}<html ${name}="${value}">${source.slice(at)}`;
  }
  const tag = source.slice(html.start, html.contentStart);
  const next = rewriteStartTag(tag, "html", name, value);
  return next === tag
    ? source
    : source.slice(0, html.start) + next + source.slice(html.contentStart);
}
