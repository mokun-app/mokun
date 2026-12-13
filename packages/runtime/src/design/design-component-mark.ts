import { COMPONENT_MARK } from "./design-system-components.js";
import { parseHtmlTree, type HtmlChild, type HtmlElement } from "./design-html-tree.js";

/**
 * The `data-component` mark of a component snippet: written into the start tags
 * of the elements a page copies, so a page built from a snippet says which
 * component it took, whole or in part. Only start tags change.
 */

export const isElement = (child: HtmlChild): child is HtmlElement => child.kind === "element";

/** The elements the source writes at its top level: the parser's implied `html` / `body` wrappers are looked through. */
export function writtenRoots(node: HtmlElement): HtmlElement[] {
  return node.children
    .filter(isElement)
    .flatMap((child) => (child.contentStart > child.start ? [child] : writtenRoots(child)));
}

/** `html` with ` <attributes>` added to the start tag of each of `elements`, after the attributes it has. */
export function markElements(
  html: string,
  elements: readonly HtmlElement[],
  attributes: string
): string {
  let out = html;
  for (const el of [...elements].sort((a, b) => b.start - a.start)) {
    // Before the start tag's `>` (and its `/`), after the attributes it has.
    const close = el.contentStart - 1;
    const at = out[close - 1] === "/" ? close - 1 : close;
    const gap = /\s/.test(out[at - 1] ?? "") ? "" : " ";
    out = `${out.slice(0, at)}${gap}${attributes}${gap ? "" : " "}${out.slice(at)}`;
  }
  return out;
}

/**
 * Every top-level element of a code component's snippet marked with its id (a
 * variant also with its label): the whole component, however many variants the
 * snippet shows.
 */
export function stampRoots(html: string, id: string, variant?: string): string {
  const roots = writtenRoots(parseHtmlTree(html));
  const attrs = `${COMPONENT_MARK}="${id}"${variant ? ` data-variant="${variant.replace(/"/g, "&quot;")}"` : ""}`;
  return markElements(html, roots, attrs);
}
