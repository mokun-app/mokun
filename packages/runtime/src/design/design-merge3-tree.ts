import { createHash } from "node:crypto";

import { lexicalWordSet, wordSetOverlap } from "../utils/text-segmentation.js";
import { parseHtmlTree, VOID_TAGS, type HtmlElement } from "../utils/html-tree.js";

/**
 * The view of a page the three-way take-over (`design-merge3.ts`) compares: the
 * element tree of `design-html-tree.ts` as items with a fingerprint, plus the
 * matching of one item list against another. An item is an element or a
 * non-blank text; blank text stays formatting and is never compared.
 */

export interface MergeNode {
  /** `#text` for a text item. */
  tag: string;
  /** The element's stable id when the page writes one (`data-slide-id`, `id`, `data-component`); "" otherwise. */
  key: string;
  /** Hash over the item and everything inside it. */
  fp: string;
  /** Hash over the item's tag and attributes only (text: its text). */
  own: string;
  attrs: ReadonlyMap<string, string>;
  /** A text item's whitespace-collapsed text; an element's whole shown text. */
  text: string;
  kids: MergeNode[];
  /** Source range of the item in its page: an element from `<` to after its end tag. */
  start: number;
  end: number;
  /** Where an element's content begins and the start tag ends (`start` for a text). */
  contentStart: number;
  /** Where an element's content ends (`start` for a text). */
  contentEnd: number;
  /** The page does not write this element's tags (an implied `head` / `body`). */
  implied: boolean;
}

/** Stable-id attributes, strongest first. */
const KEY_ATTRIBUTES = ["data-slide-id", "id", "data-component"] as const;

/**
 * Smallest word overlap (Jaccard) at which two unmatched items of one tag are one item that was edited.
 * @provenance design
 */
const SAME_ITEM_OVERLAP = 0.4;

const hash = (text: string): string =>
  createHash("sha256").update(text).digest("base64url").slice(0, 22);

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

function attrFingerprint(attrs: ReadonlyMap<string, string>): string {
  return JSON.stringify(
    [...attrs]
      .map(([name, value]) => [name, collapse(value)])
      .sort((a, b) => (a[0]! < b[0]! ? -1 : 1))
  );
}

/** The end of an element in its source: after its end tag when it has one. */
function elementEnd(html: string, el: HtmlElement): number {
  if (VOID_TAGS.has(el.tag)) return el.contentStart;
  const close = new RegExp(`^</${el.tag}\\s*>`, "i").exec(
    html.slice(el.contentEnd, el.contentEnd + 256)
  );
  return el.contentEnd + (close ? close[0].length : 0);
}

function toNode(html: string, el: HtmlElement): MergeNode {
  const kids: MergeNode[] = [];
  for (const child of el.children) {
    if (child.kind === "element") {
      kids.push(toNode(html, child));
      continue;
    }
    const text = collapse(html.slice(child.start, child.end));
    if (!text) continue;
    kids.push({
      tag: "#text",
      key: "",
      fp: hash(`#${text}`),
      own: hash(`#${text}`),
      attrs: new Map(),
      text,
      kids: [],
      start: child.start,
      end: child.end,
      contentStart: child.start,
      contentEnd: child.start,
      implied: false
    });
  }
  const own = hash(`${el.tag}${attrFingerprint(el.attrs)}`);
  const key = KEY_ATTRIBUTES.map((name) => ({ name, value: el.attrs.get(name) }))
    .filter((attribute) => attribute.value)
    .map((attribute) => `${attribute.name}=${attribute.value}`)[0];
  const implied = el.contentStart === el.start;
  return {
    tag: el.tag,
    key: key ?? "",
    fp: hash(`${own}(${kids.map((kid) => kid.fp).join(",")})`),
    own,
    attrs: el.attrs,
    text: kids.map((kid) => kid.text).join(" "),
    kids,
    start: el.start,
    end: implied ? el.contentEnd : elementEnd(html, el),
    contentStart: el.contentStart,
    contentEnd: el.contentEnd,
    implied
  };
}

/** The tree of a page: its `html` element. */
export function buildMergeTree(html: string): MergeNode {
  return toNode(html, parseHtmlTree(html));
}

/**
 * Which item of `b` is each item of `a`, by index. Matched in passes: the
 * stable id; the identical subtree; the same tag and attributes; the same tag
 * with similar text; and, when both lists hold the same number of such items
 * left over, the same tag in order. What stays unmatched was added or removed.
 */
export function matchLists(a: readonly MergeNode[], b: readonly MergeNode[]): Map<number, number> {
  const map = new Map<number, number>();
  const taken = new Set<number>();
  const link = (i: number, j: number): void => {
    map.set(i, j);
    taken.add(j);
  };
  const free = (list: readonly MergeNode[], used: (i: number) => boolean) =>
    list.map((_, i) => i).filter((i) => !used(i));
  const pass = (same: (x: MergeNode, y: MergeNode) => boolean): void => {
    for (const i of free(a, (n) => map.has(n))) {
      const j = free(b, (n) => taken.has(n)).find((n) => same(a[i]!, b[n]!));
      if (j !== undefined) link(i, j);
    }
  };
  const uniqueKey = (list: readonly MergeNode[], node: MergeNode): boolean =>
    node.key !== "" && list.filter((other) => other.key === node.key).length === 1;
  pass((x, y) => uniqueKey(a, x) && uniqueKey(b, y) && x.key === y.key && x.tag === y.tag);
  pass((x, y) => x.fp === y.fp);
  pass((x, y) => x.own === y.own);
  for (const i of free(a, (n) => map.has(n))) {
    const words = lexicalWordSet(a[i]!.text);
    let best: { j: number; score: number } | undefined;
    for (const j of free(b, (n) => taken.has(n))) {
      if (b[j]!.tag !== a[i]!.tag) continue;
      const score = wordSetOverlap(words, lexicalWordSet(b[j]!.text));
      if (score >= SAME_ITEM_OVERLAP && (!best || score > best.score)) best = { j, score };
    }
    if (best) link(i, best.j);
  }
  const tags = new Set(free(a, (n) => map.has(n)).map((i) => a[i]!.tag));
  for (const tag of tags) {
    const left = free(a, (n) => map.has(n)).filter((i) => a[i]!.tag === tag);
    const right = free(b, (n) => taken.has(n)).filter((j) => b[j]!.tag === tag);
    if (left.length === right.length) left.forEach((i, at) => link(i, right[at]!));
  }
  return map;
}
