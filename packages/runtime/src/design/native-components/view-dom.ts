import { VOID_TAGS } from "../../utils/html-tree.js";
import { escapeAttr, escapeHtml } from "../office-slide-html/html.js";

/** The web recreation of a SwiftUI view while it is built: an element tree with inline styles. */
export interface El {
  tag: string;
  attrs: Array<[string, string]>;
  style: Map<string, string>;
  kids: Array<El | string>;
  /** A background, border, shadow or clip has been applied: later padding and frames sit outside it. */
  painted: boolean;
}

export function el(
  tag: string,
  style: Record<string, string> = {},
  kids: Array<El | string> = [],
  attrs: Array<[string, string]> = []
): El {
  return { tag, attrs, style: new Map(Object.entries(style)), kids, painted: false };
}

/** An element around `inner`, for a modifier that applies outside what is already painted. */
export const wrap = (inner: El, style: Record<string, string>): El => el("div", style, [inner]);

export function serialize(node: El | string): string {
  if (typeof node === "string") return escapeHtml(node);
  const style = [...node.style].map(([key, value]) => `${key}: ${value}`).join("; ");
  const attrs = [
    ...node.attrs.map(([key, value]) => ` ${key}="${escapeAttr(value)}"`),
    ...(style ? [` style="${escapeAttr(style)}"`] : [])
  ].join("");
  if (VOID_TAGS.has(node.tag)) return `<${node.tag}${attrs}>`;
  return `<${node.tag}${attrs}>${node.kids.map(serialize).join("")}</${node.tag}>`;
}
