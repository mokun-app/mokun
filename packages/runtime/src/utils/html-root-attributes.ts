import { parseHtmlTree, type HtmlElement } from "./html-tree.js";

export function htmlElement(source: string): HtmlElement | null {
  const root = parseHtmlTree(source);
  return root.children.find((child): child is HtmlElement => child.kind === "element") ?? null;
}

export function readRootAttributes(source: string): Map<string, string> {
  return htmlElement(source)?.attrs ?? new Map<string, string>();
}
