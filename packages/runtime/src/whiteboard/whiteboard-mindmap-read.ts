/**
 * Reading the model's mind-map input — every shape a tree arrives in — into
 * one `MindTree` (added to a board by `whiteboard-mindmap-input.ts`):
 * - the shorthand `{mindmap: "Topic", children: ["Idea", {text: "Group",
 *   children: […]}]}` in any spelling a local model sends: stringified
 *   arrays, `branches`, `{"Group": [...]}` maps, `{type: "mindmap"}`, a
 *   `root: {…}` object, a list right after a node as that node's children;
 * - a tree written as links between the items of one list is read by
 *   `whiteboard-mindmap-links.ts`.
 * Only structure the model wrote is read — a tree is never guessed from id
 * spelling or words. What cannot be read is counted and reported, never
 * dropped silently. Browser-safe.
 */

import { isRecord } from "../utils/unknown-record.js";
import { parseJsonText } from "./whiteboard-input-coerce.js";

import { truncate } from "../utils/text-utils.js";
import { WHITEBOARD_LIMITS } from "./whiteboard-spec-types.js";
type Raw = Record<string, unknown>;

/** Caps for the shorthand: a readable map, not a dump. */
export const MIND_MAX_NODES = 120; // @provenance cap
export const MIND_MAX_DEPTH = 5; // @provenance cap

export interface MindTree {
  text: string;
  /** The id the model gave the node — kept when it is free, so later ops can name it. */
  id?: string;
  children: MindTree[];
}

export const MIND_KEYS = ["mindmap", "mindMap", "mind_map"];
/** Words of a node: any kind's words key (`{sticky: "…", children}` is a node too). */
const TEXT_KEYS = [
  "text",
  "title",
  "label",
  "name",
  "topic",
  "node",
  "root",
  "content",
  "sticky",
  "note",
  "card"
];
export const MIND_CHILD_KEYS = [
  "children",
  "branches",
  "nodes",
  "items",
  "subtopics",
  "topics",
  "ideas"
];
/** Keys only a tree has: an item carrying one is a mind map even without a `mindmap` key. */
const TREE_KEYS = ["children", "branches"];
/** `kind`/`type` values that name a mind map: mindmap, mind_map, mind-map, "mind map". */
const MIND_KIND_RE = /^mind[\s_-]?map$/i;
/** Local models JSON-stringify arrays and objects: accept both forms. */
const coerceJson = (value: unknown): unknown => parseJsonText(value);

/** `kind`/`type` keys of `raw` that name a mind map. */
export function mindKindKeys(raw: Raw): string[] {
  return ["kind", "type"].filter((key) => {
    const value = raw[key];
    return typeof value === "string" && MIND_KIND_RE.test(value.trim());
  });
}

/**
 * `{mindmap: …}` (any spelling), `{kind|type: "mindmap"}`, or a worded item
 * with children (`{text: "Topic", children: […]}`) — no other element holds
 * children, so reading it as a plain text would silently drop the tree.
 */
export function isMindMapInput(value: unknown): value is Raw {
  if (!isRecord(value)) return false;
  if (
    MIND_KEYS.some((key) => value[key] !== undefined && value[key] !== false) ||
    mindKindKeys(value).length > 0
  )
    return true;
  const hasTree = TREE_KEYS.some((key) => {
    const list = coerceJson(value[key]);
    return Array.isArray(list) && list.length > 0;
  });
  return hasTree && nodeWords(value) !== undefined;
}

/** The words of one tree item: a mind key's topic, else its first words key. */
export function nodeWords(raw: Raw): string | undefined {
  for (const key of [...MIND_KEYS, ...TEXT_KEYS]) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/** The key holding an item's children, and the list (an array, or a map `{"Features": ["a", "b"]}`). */
export function childEntries(raw: Raw): { key?: string; list: unknown[] } {
  for (const key of MIND_CHILD_KEYS) {
    const value = coerceJson(raw[key]);
    if (Array.isArray(value)) return { key, list: value };
    if (isRecord(value))
      return { key, list: Object.entries(value).map(([text, children]) => ({ text, children })) };
  }
  return { list: [] };
}

interface ReadBudget {
  nodes: number;
  /** Nodes over the node / depth cap. */
  cut: number;
  /** Items with no words to show: not on the map. */
  unread: number;
  /** Node texts longer than a node holds, as sent. */
  long: string[];
}

function parseNode(value: unknown, depth: number, budget: ReadBudget): MindTree | undefined {
  const input = coerceJson(value);
  let text: string | undefined;
  let id: string | undefined;
  let children: unknown[] = [];
  if (typeof input === "string" || typeof input === "number") text = String(input).trim();
  else if (isRecord(input)) {
    text = nodeWords(input);
    children = childEntries(input).list;
    if (typeof input.id === "string" && input.id.trim()) id = input.id.trim().slice(0, 120);
    // `{"Features": ["a", "b"]}` — a one-entry map is a node with children.
    const keys = Object.keys(input);
    if (
      !text &&
      keys.length === 1 &&
      !MIND_CHILD_KEYS.includes(keys[0]!) &&
      Array.isArray(coerceJson(input[keys[0]!]))
    ) {
      text = keys[0]!;
      children = coerceJson(input[keys[0]!]) as unknown[];
    }
  }
  if (!text) {
    budget.unread += 1;
    return undefined;
  }
  if (budget.nodes <= 0) {
    budget.cut += 1;
    return undefined;
  }
  budget.nodes -= 1;
  if (text.length > WHITEBOARD_LIMITS.mindNodeChars) budget.long.push(text);
  const kept = truncate(text, WHITEBOARD_LIMITS.mindNodeChars, "");
  const node: MindTree = { text: kept, ...(id ? { id } : {}), children: [] };
  if (depth >= MIND_MAX_DEPTH) {
    budget.cut += children.length;
    return node;
  }
  parseChildren(node, children, depth, budget);
  return node;
}

/** `node`'s children; `["Group", ["a", "b"]]` — a list right after a node holds THAT node's children. */
function parseChildren(
  node: MindTree,
  children: unknown[],
  depth: number,
  budget: ReadBudget
): void {
  let previous: MindTree | undefined;
  for (const child of children) {
    const list = coerceJson(child);
    if (Array.isArray(list)) {
      // A list with no node right before it belongs to nothing the model named.
      if (!previous) budget.unread += list.length;
      else if (depth + 1 >= MIND_MAX_DEPTH) budget.cut += list.length;
      else parseChildren(previous, list, depth + 1, budget);
      previous = undefined;
      continue;
    }
    previous = parseNode(child, depth + 1, budget);
    if (previous) node.children.push(previous);
  }
}

/** The tree a `{mindmap: …}` input describes: the root text + its children, in any of the accepted spellings. */
export function parseMindMapInput(raw: Raw): {
  tree: MindTree | undefined;
  cut: number;
  unread: number;
  long: string[];
} {
  const budget: ReadBudget = { nodes: MIND_MAX_NODES, cut: 0, unread: 0, long: [] };
  const key = MIND_KEYS.find((item) => raw[item] !== undefined);
  let value = key ? coerceJson(raw[key]) : undefined;
  let rootRaw: Raw = { ...raw };
  for (const item of mindKindKeys(raw)) delete rootRaw[item];
  // `{type: "mindmap", root: {text, children}}`: with no topic named, the root object is the topic node.
  if (value === undefined || value === true) {
    const rootKey = ["root", "topic", "center"].find((item) => isRecord(coerceJson(raw[item])));
    if (rootKey) {
      value = coerceJson(raw[rootKey]);
      delete rootRaw[rootKey];
    }
  }
  // `{mindmap: {mindmap: "Topic", children}}`: unwrap — the innermost mind key holds the topic.
  while (isRecord(value)) {
    rootRaw = { ...rootRaw, ...value };
    const inner = MIND_KEYS.find(
      (item) => value !== undefined && isRecord(value) && value[item] !== undefined
    );
    value = inner ? coerceJson((value as Raw)[inner]) : undefined;
  }
  if (typeof value === "string") rootRaw.text = value;
  for (const item of MIND_KEYS) delete rootRaw[item];
  // The root's children live beside it or inside `{mindmap: {…}}`.
  const tree = parseNode(rootRaw, 0, budget);
  return { tree, cut: budget.cut, unread: budget.unread, long: budget.long };
}

/** Every node's words in `tree`, loosely compared (case and spacing). */
export function treeWords(tree: MindTree | undefined, into = new Set<string>()): Set<string> {
  if (!tree) return into;
  into.add(looseWords(tree.text));
  for (const child of tree.children) treeWords(child, into);
  return into;
}

/** Words compared without case and spacing. */
export function looseWords(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}
