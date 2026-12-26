import { VOID_TAGS } from "../../utils/html-tree.js";
import { escapeHtml } from "../office-slide-html/html.js";
import type { JsxNode } from "./jsx.js";

/**
 * A component's markup as the static HTML its source writes: intrinsic
 * elements, their fixed attributes and classes, the text between them. A
 * computed child shows as a sample text (`children` → the component's name,
 * another slot → the prop's name). Event handlers, refs, inline styles and
 * every attribute computed at run time are left out — the snippet is a
 * described component, not a rendering.
 */

/** Attributes React spells differently from HTML. */
const RENAMED: Readonly<Record<string, string>> = { className: "class", htmlFor: "for" };
/** camelCase names HTML and SVG keep as written. */
const KEPT_CAMEL = new Set(["viewBox", "preserveAspectRatio", "tabIndex"]);
/** Attributes that carry behavior or identity of the React tree, not markup. */
const DROPPED = new Set(["ref", "key", "style", "children", "dangerouslySetInnerHTML"]);

function attributeName(name: string): string | null {
  if (DROPPED.has(name) || /^on[A-Z]/.test(name)) return null;
  const renamed = RENAMED[name];
  if (renamed) return renamed;
  if (KEPT_CAMEL.has(name)) return name === "tabIndex" ? "tabindex" : name;
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function render(node: JsxNode, sample: string): string {
  if (node.kind === "text") return escapeHtml(node.text);
  if (node.kind === "slot") return escapeHtml(node.name === "children" ? sample : node.name);
  const attrs = node.attrs.flatMap((attr) => {
    const name = attributeName(attr.name);
    if (!name || !/^[a-zA-Z_:][\w:.-]*$/.test(name)) return [];
    return [attr.value === null ? name : `${name}="${escapeHtml(attr.value)}"`];
  });
  const open = `<${node.tag}${attrs.length > 0 ? ` ${attrs.join(" ")}` : ""}`;
  if (VOID_TAGS.has(node.tag)) return `${open}>`;
  return `${open}>${node.children.map((child) => render(child, sample)).join("")}</${node.tag}>`;
}

/** The static HTML of a component's markup, or null when it writes no intrinsic element. */
export function describeMarkup(markup: readonly JsxNode[], sample: string): string | null {
  const html = markup.map((node) => render(node, sample)).join("");
  return /<[a-z]/i.test(html) ? html : null;
}
