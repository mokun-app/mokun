import {
  attr,
  childElements,
  firstChild,
  localName,
  type XmlElement
} from "../../tools/document/xml-lite.js";

/**
 * Reading helpers over the document plane's XML tree (`tools/document/xml-lite.ts`),
 * matched on local names so `a:` / `p:` / `c:` prefixes never matter.
 */

export { attr, childElements, firstChild, localName, type XmlElement };

/** An element with nothing in it, for readers that take an optional holder. */
export const EMPTY: XmlElement = { name: "", attrs: {}, children: [] };

/** The element at a `/`-separated path of local names, or undefined. */
export function at(element: XmlElement | undefined, path: string): XmlElement | undefined {
  let current = element;
  for (const name of path.split("/")) {
    if (!current) return undefined;
    current = firstChild(current, name);
  }
  return current;
}

/** A numeric attribute, or undefined when absent or not a finite number. */
export function numAttr(element: XmlElement | undefined, name: string): number | undefined {
  const raw = element ? attr(element, name) : undefined;
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** An OOXML boolean attribute (`1` / `true`), or undefined when absent. */
export function boolAttr(element: XmlElement | undefined, name: string): boolean | undefined {
  const raw = element ? attr(element, name) : undefined;
  if (raw === undefined) return undefined;
  return raw === "1" || raw === "true";
}

/** The text of an element (its string children, joined). */
export function textOf(element: XmlElement | undefined): string {
  return element
    ? element.children.filter((child): child is string => typeof child === "string").join("")
    : "";
}

/**
 * The children of a shape tree that count, with a markup-compatibility wrapper
 * replaced by its `Choice` branch (else its `Fallback`).
 */
export function shapeChildren(tree: XmlElement): XmlElement[] {
  return childElements(tree).flatMap((child) => {
    if (localName(child.name) !== "AlternateContent") return [child];
    const branch = firstChild(child, "Choice") ?? firstChild(child, "Fallback");
    return branch ? shapeChildren(branch) : [];
  });
}
