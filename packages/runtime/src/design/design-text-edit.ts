/**
 * A text change of one picked element, written into the page source. The
 * element is found by the selector the picker emitted (`design-html-tree.ts`)
 * and only its own text node is replaced — never a look-alike elsewhere, never
 * markup or attribute values. Without a usable selector the text must occur
 * exactly once among the page's text nodes.
 */

import { decodeEntities } from "../utils/html-to-markdown.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { refuse, type DesignRefusal } from "./design-error.js";
import {
  RAW_TEXT_TAGS,
  parseHtmlTree,
  type HtmlElement,
  type HtmlText
} from "../utils/html-tree.js";
import { selectElements, visibleTextNodes } from "../tools/artifact/design-html-select.js";
import { TEXT_RUN_INLINE_TAGS } from "./design-edit-properties.js";

export interface TextEdit {
  from: string;
  to: string;
  /** The picker's selector for the element that shows `from`. */
  selector?: string;
}

/** A line with inline markup, edited as the runs of text between and around that markup. */
export interface TextRunsEdit {
  selector: string;
  /** One entry per own non-whitespace text node of the element, in document order. */
  runs: Array<{ from: string; to: string }>;
}

export type TextEditResult = { ok: true; html: string } | DesignRefusal;

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

export const escapeHtmlText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const SPLIT_BY_MARKUP = refuse("edit_text_split");
const CHANGED_SINCE_PICK = refuse("edit_text_changed");

/**
 * The text node an element shows its text in, when `from` is exactly that
 * text; a refusal when the selector names the element but its text cannot be
 * edited as one node; null when the selector does not name exactly one element.
 */
function ownTextNode(
  root: HtmlElement,
  html: string,
  selector: string,
  from: string
): HtmlText | DesignRefusal | null {
  const compounds = parseEditSelector(selector);
  const matches = compounds ? selectElements(root, compounds) : [];
  const element = matches.length === 1 ? matches[0]! : null;
  if (!element) return null;
  if (
    RAW_TEXT_TAGS.has(element.tag) ||
    element.children.some((child) => child.kind === "element")
  ) {
    return SPLIT_BY_MARKUP;
  }
  const texts = element.children.filter(
    (child): child is HtmlText =>
      child.kind === "text" && html.slice(child.start, child.end).trim() !== ""
  );
  if (texts.length !== 1) return SPLIT_BY_MARKUP;
  const only = texts[0]!;
  return collapse(decodeEntities(html.slice(only.start, only.end))) === collapse(from)
    ? only
    : CHANGED_SINCE_PICK;
}

function uniqueHit(
  html: string,
  root: HtmlElement,
  from: string
): { start: number; end: number } | number {
  const needles = [...new Set([from, escapeHtmlText(from)])];
  // Where each match begins; of two needles starting at one place (`a &` / `a &amp;`) the longer is the text.
  const hits = new Map<number, number>();
  for (const node of visibleTextNodes(root)) {
    const source = html.slice(node.start, node.end);
    for (const needle of needles) {
      for (let at = source.indexOf(needle); at !== -1; at = source.indexOf(needle, at + 1)) {
        hits.set(
          node.start + at,
          Math.max(hits.get(node.start + at) ?? 0, node.start + at + needle.length)
        );
      }
    }
  }
  if (hits.size !== 1) return hits.size;
  const [start, end] = [...hits][0]!;
  return { start, end };
}

const onlyInline = (element: HtmlElement): boolean =>
  element.children.every(
    (child) =>
      child.kind === "text" ||
      (TEXT_RUN_INLINE_TAGS.has(child.tag) && !RAW_TEXT_TAGS.has(child.tag) && onlyInline(child))
  );

/** The element's own text nodes that show text, in document order. */
function ownTexts(element: HtmlElement, html: string): HtmlText[] {
  return element.children.filter(
    (child): child is HtmlText =>
      child.kind === "text" && html.slice(child.start, child.end).trim() !== ""
  );
}

/** Replace each own text node of the one element `selector` names; its markup and attributes stay as written. */
function editTextRuns(html: string, edit: TextRunsEdit): TextEditResult {
  const compounds = parseEditSelector(edit.selector);
  const matches = compounds ? selectElements(parseHtmlTree(html), compounds) : [];
  const element = matches.length === 1 ? matches[0]! : null;
  if (!element) return refuse("edit_target_missing");
  if (RAW_TEXT_TAGS.has(element.tag) || !onlyInline(element)) return SPLIT_BY_MARKUP;
  const nodes = ownTexts(element, html);
  if (nodes.length === 0 || nodes.length !== edit.runs.length) return SPLIT_BY_MARKUP;
  const changed = nodes.some(
    (node, index) =>
      collapse(decodeEntities(html.slice(node.start, node.end))) !==
      collapse(edit.runs[index]!.from)
  );
  if (changed) return CHANGED_SINCE_PICK;
  let out = html;
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]!;
    const source = html.slice(node.start, node.end);
    const lead = /^\s*/.exec(source)![0];
    const trail = source.slice(source.trimEnd().length);
    const text = lead + escapeHtmlText(edit.runs[index]!.to.trim()) + trail;
    out = out.slice(0, node.start) + text + out.slice(node.end);
  }
  return { ok: true, html: out };
}

export function editText(html: string, edit: TextEdit | TextRunsEdit): TextEditResult {
  if ("runs" in edit) return editTextRuns(html, edit);
  const from = edit.from.trim();
  if (!from) return refuse("edit_no_text");
  const root = parseHtmlTree(html);
  const node = edit.selector ? ownTextNode(root, html, edit.selector, from) : null;
  if (node && "ok" in node) return node;
  if (node) {
    const source = html.slice(node.start, node.end);
    const lead = /^\s*/.exec(source)![0];
    const trail = source.slice(source.trimEnd().length);
    const text = lead + escapeHtmlText(edit.to.trim()) + trail;
    return { ok: true, html: html.slice(0, node.start) + text + html.slice(node.end) };
  }
  const hit = uniqueHit(html, root, from);
  if (typeof hit === "number") {
    return hit > 1 ? refuse("edit_text_ambiguous", { count: hit }) : SPLIT_BY_MARKUP;
  }
  return {
    ok: true,
    html: html.slice(0, hit.start) + escapeHtmlText(edit.to) + html.slice(hit.end)
  };
}
