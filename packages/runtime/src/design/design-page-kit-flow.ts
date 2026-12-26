import { existsSync } from "node:fs";
import path from "node:path";

import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { COMPONENT_MARK, isCodeEntry, readComponentIndex } from "./design-system-components.js";

/**
 * Does a flowing page — any medium that is not a deck — take the components of
 * a system built from code? A deck is judged slide by slide
 * (`design-page-kit-use.ts`); a page of a website, an app screen, a document
 * has no slide geometry to compare, so the evidence is the mark alone: some
 * element carries the `data-component` of one of the system's components. The
 * check applies only to a system with code components (their catalog entries
 * name a source file), whose snippets are flowing HTML; the slides of a sample
 * deck are not a kit for a web page. Report only, like the deck check.
 */

function marksOf(node: HtmlElement, into: Set<string>): void {
  const mark = node.attrs.get(COMPONENT_MARK);
  if (mark) into.add(mark);
  for (const child of node.children) if (child.kind === "element") marksOf(child, into);
}

/**
 * What a flowing page leaves of the system's code components unused: one
 * sentence, or none when it takes one. Null when the system has no code
 * components, so the page is not judged at all.
 */
export function flowKitFindings(html: string, filesDir: string): string[] | null {
  const components = readComponentIndex(filesDir).filter(isCodeEntry);
  if (components.length === 0) return null;
  const marks = new Set<string>();
  marksOf(parseHtmlTree(html), marks);
  if (components.some((entry) => marks.has(entry.id))) return [];
  const mount = existsSync(path.join(filesDir, "components", "bundle.js"))
    ? " (or mount it from design-system/components/bundle.js)"
    : "";
  return [
    `no element is built from one of the system's ${components.length} code components (none carries its ${COMPONENT_MARK} mark): where a component fits, copy its snippet with its ${COMPONENT_MARK} attributes${mount} and change only the content — a look-alike drifts from the product`
  ];
}
