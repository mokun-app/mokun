/**
 * Pure half of `find`: an ARIA tree (Playwright's `ai` snapshot text) becomes
 * nodes with refs, and a query ranks them. Matching is folded text comparison
 * (`foldForMatch`: case, Latin accents, compatibility forms) over the fields an
 * element shows — name, visible text and value, placeholder / title / alt,
 * link target — with ICU words for partial hits. There are no word lists: what
 * counts as a stop word is decided by length alone, so every script ranks the
 * same way.
 */

import {
  latinEquivalentLength,
  foldForMatch,
  segmentWords
} from "../../utils/text-segmentation.js";
import { INTERACTIVE_ROLES, parseAriaLine } from "./browser-pane-snapshot.js";
import { capText } from "./browser-pane-text.js";

/** One element of the tree that can be acted on (it has a ref). */
export interface FindNode {
  ref: string;
  role: string;
  name: string;
  /** Text the element shows: its own text, its value, text of ref-less descendants. */
  text: string;
  /** Placeholder, title, alt and link target, each its own field. */
  attrs: string[];
  /** Document order. */
  index: number;
  /** Index of the nearest ancestor with a ref, if any. */
  parent: number;
}

export interface FindQuery {
  text?: string;
  name?: string;
  role?: string;
}

export interface RankedMatch {
  ref: string;
  role: string;
  name: string;
  text?: string;
  /** The placeholder / title / alt / link target that produced the match, when it did. */
  matchedAttr?: string;
}

/** Matched field weights: what the element is called outranks what it contains. */
const FIELD_WEIGHT = { name: 1, text: 0.85, attr: 0.8, link: 0.5 } as const;

/**
 * Bonus of an element an action can address over a passive one with the same match.
 * @provenance design
 */
const INTERACTIVE_BONUS = 0.1;

/**
 * Share of the query's weight that words of it must cover in a field to count as a partial match.
 * @provenance design
 */
const MIN_WORD_COVERAGE = 0.5;

/**
 * Longest `name` / `text` returned per match, in Latin-character equivalents.
 * @provenance cap
 */
const FIELD_MAX_CHARS = 120;

interface Open {
  depth: number;
  node: number;
}

function addText(node: FindNode, text: string): void {
  if (text) node.text = node.text ? `${node.text} ${text}` : text;
}

/** The nodes of an `ai` ARIA snapshot that carry a ref; ref-less ones lend their text to the nearest ancestor that does. */
export function parseAriaTree(tree: string): FindNode[] {
  const nodes: FindNode[] = [];
  const open: Open[] = [];
  for (const line of tree.split("\n")) {
    const parsed = parseAriaLine(line);
    if (!parsed) continue;
    const { depth, role, name, ref, inline } = parsed;
    while (open.length > 0 && open[open.length - 1]!.depth >= depth) open.pop();
    const owner = open.length > 0 ? nodes[open[open.length - 1]!.node] : undefined;
    if (role.startsWith("/")) {
      if (owner && (role === "/placeholder" || role === "/url")) owner.attrs.push(inline);
      continue;
    }
    if (!ref || role === "text") {
      if (owner)
        addText(owner, role === "text" ? inline : [name, inline].filter(Boolean).join(" "));
      if (!ref) continue;
    }
    nodes.push({
      ref,
      role,
      name,
      text: inline,
      attrs: [],
      index: nodes.length,
      parent: owner?.index ?? -1
    });
    open.push({ depth, node: nodes.length - 1 });
  }
  return nodes;
}

interface FoldedQuery {
  whole: string;
  length: number;
  words: { word: string; weight: number }[];
}

export function foldQuery(text: string): FoldedQuery {
  const whole = foldForMatch(text).trim();
  const words = segmentWords(whole).map((word) => ({ word, weight: latinEquivalentLength(word) }));
  return { whole, length: [...whole].length, words };
}

/** 0 to 1: how well `field` answers the query — equal, containing it (tighter is better), or covering its words. */
export function fieldScore(field: string, query: FoldedQuery): number {
  if (!field || !query.whole) return 0;
  const folded = foldForMatch(field);
  if (folded === query.whole) return 1;
  if (folded.includes(query.whole)) return 0.6 + 0.4 * (query.length / [...folded].length);
  const total = query.words.reduce((sum, entry) => sum + entry.weight, 0);
  if (total === 0) return 0;
  const covered = query.words
    .filter((entry) => folded.includes(entry.word))
    .reduce((sum, entry) => sum + entry.weight, 0);
  return covered / total >= MIN_WORD_COVERAGE ? 0.55 * (covered / total) : 0;
}

function nodeScore(node: FindNode, query: FoldedQuery): number {
  const scores = [
    FIELD_WEIGHT.name * fieldScore(node.name, query),
    FIELD_WEIGHT.text * fieldScore(node.text, query),
    ...node.attrs.map((attr) => FIELD_WEIGHT.attr * fieldScore(attr, query))
  ];
  return Math.max(...scores);
}

/** The best-scoring attribute when it, and not the name or text, carries the match. */
function matchedAttribute(node: FindNode, query: FoldedQuery): string | undefined {
  if (!query.whole) return undefined;
  const own = Math.max(
    FIELD_WEIGHT.name * fieldScore(node.name, query),
    FIELD_WEIGHT.text * fieldScore(node.text, query)
  );
  let best: { attr: string; score: number } | undefined;
  for (const attr of node.attrs) {
    const score = FIELD_WEIGHT.attr * fieldScore(attr, query);
    if (score > own && (!best || score > best.score)) best = { attr, score };
  }
  return best?.attr;
}

function hasRole(node: FindNode, role: string | undefined): boolean {
  return !role || node.role === role.trim().toLowerCase();
}

/**
 * Rank `nodes` against `query`: the role is a filter, `name` must be part of the
 * element's name, `text` (or `name` when it is alone) is what ranks. Better
 * match first, addressable elements ahead of passive ones, document order for
 * ties. A child that only repeats the name of a matching addressable parent
 * (the image inside a button) is left out.
 */
export function rankNodes(
  nodes: readonly FindNode[],
  query: FindQuery,
  limit: number
): { matches: RankedMatch[]; truncated: boolean } {
  const search = foldQuery(query.text ?? query.name ?? "");
  const nameFilter = query.text && query.name ? foldForMatch(query.name).trim() : "";
  const scored = new Map<number, number>();
  for (const node of nodes) {
    if (!hasRole(node, query.role)) continue;
    if (nameFilter && !foldForMatch(node.name).includes(nameFilter)) continue;
    const base = search.whole ? nodeScore(node, search) : 1;
    if (base <= 0) continue;
    scored.set(node.index, base + (INTERACTIVE_ROLES.has(node.role) ? INTERACTIVE_BONUS : 0));
  }
  const kept = nodes.filter(
    (node) => scored.has(node.index) && !repeatsParent(node, nodes, scored)
  );
  kept.sort((a, b) => scored.get(b.index)! - scored.get(a.index)! || a.index - b.index);
  return {
    matches: kept.slice(0, limit).map((node) => toMatch(node, matchedAttribute(node, search))),
    truncated: kept.length > limit
  };
}

function repeatsParent(
  node: FindNode,
  nodes: readonly FindNode[],
  scored: ReadonlyMap<number, number>
): boolean {
  const parent = node.parent >= 0 ? nodes[node.parent] : undefined;
  if (!parent || !node.name || !scored.has(parent.index)) return false;
  return (
    INTERACTIVE_ROLES.has(parent.role) && foldForMatch(parent.name) === foldForMatch(node.name)
  );
}

function toMatch(node: FindNode, attr: string | undefined): RankedMatch {
  const name = capText(node.name, FIELD_MAX_CHARS).text;
  const text = capText(node.text, FIELD_MAX_CHARS).text;
  return {
    ref: node.ref,
    role: node.role,
    name,
    ...(text && foldForMatch(text) !== foldForMatch(name) ? { text } : {}),
    ...(attr ? { matchedAttr: capText(attr, FIELD_MAX_CHARS).text } : {})
  };
}

/** Several trees as one list: indexes renumbered, an element seen twice kept once with the attributes of both. */
export function mergeNodes(lists: readonly (readonly FindNode[])[]): FindNode[] {
  const merged: FindNode[] = [];
  const byRef = new Map<string, FindNode>();
  for (const list of lists) {
    const offset = new Map<number, number>();
    for (const node of list) {
      const known = byRef.get(node.ref);
      if (known) {
        known.attrs.push(...node.attrs.filter((attr) => !known.attrs.includes(attr)));
        offset.set(node.index, known.index);
        continue;
      }
      const copy = { ...node, attrs: [...node.attrs], index: merged.length };
      copy.parent = node.parent >= 0 ? (offset.get(node.parent) ?? -1) : -1;
      offset.set(node.index, copy.index);
      merged.push(copy);
      byRef.set(copy.ref, copy);
    }
  }
  return merged;
}
