/**
 * Reading the model's mind-map input — every shape a tree arrives in — into
 * one `MindTree` (added to a board by `whiteboard-mindmap-input.ts`):
 * - the shorthand `{mindmap: "Topic", children: ["Idea", {text: "Group",
 *   children: […]}]}` in any spelling a local model sends: stringified
 *   arrays, `branches`, `{"Group": [...]}` maps, `{type: "mindmap"}`, a
 *   `root: {…}` object, a list right after a node as that node's children;
 * - a tree written as links between the items of ONE list: `parent` keys,
 *   or `children` naming the ids of other items (`linkListTrees`).
 * Only structure the model wrote is read — a tree is never guessed from id
 * spelling or words. What cannot be read is counted and reported, never
 * dropped silently. Browser-safe.
 */

import { isRecord } from "../utils/unknown-record.js";
import { parseJsonText } from "./whiteboard-input-coerce.js";
import { WHITEBOARD_MIND_MAP_FORM, WHITEBOARD_MIND_NODE_OP } from "./whiteboard-element-forms.js";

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
/** Keys that link an item to its parent item. */
const PARENT_KEYS = ["parent", "parentId", "parent_id", "under"];
/** Keys of an item's own look and place — given way to the map's layout when it becomes a node. */
const LOOK_KEYS = ["color", "fill", "shape", "x", "y", "w", "h", "width", "height", "box"];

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

// MARK: trees written as links between list items

/** One list read for links: the list with each linked tree as ONE map item, and what else to say or do. */
export interface LinkedList {
  items: unknown[];
  /**
   * Items whose `parent` names nothing in their list (a node already on the
   * board, an item of another list): added under it through the ops plane
   * (`{op: "add", parent, …}`), with their linked subtree.
   */
  deferred: Raw[];
  notes: string[];
  /** Ids of the items that became map nodes (or were deferred) — their connectors wait for the maps. */
  ids: string[];
  /** Parent → child links between items with ids: drawn by the map itself. */
  edges: Array<[string, string]>;
}

function parentRef(raw: Raw): string | undefined {
  for (const key of PARENT_KEYS) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function looseWords(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function without(raw: Raw, keys: ReadonlyArray<string>): Raw {
  const next = { ...raw };
  for (const key of keys) delete next[key];
  return next;
}

/** Per item with id-ref children: its children in order — another item's index, or a literal child. */
type ChildPlan = Array<number | { literal: unknown }>;

interface ListLinks {
  /** child → the items that named themselves its parent (by `parent`, or by listing its id). */
  parents: Map<number, Set<number>>;
  /** Items whose `parent` names nothing in the list. */
  unresolved: Map<number, string>;
  plans: Map<number, ChildPlan>;
}

/** The links the items of one list write to each other: `parent` by id (else by words), `children` by id. */
function collectLinks(
  raws: ReadonlyArray<Raw | undefined>,
  idAt: ReadonlyArray<string | undefined>,
  words: ReadonlyArray<string | undefined>
): ListLinks {
  const idIndex = new Map<string, number>();
  idAt.forEach((id, index) => id !== undefined && idIndex.set(id, index));
  const resolveParent = (ref: string, self: number): number | undefined => {
    const byId = idIndex.get(ref);
    if (byId !== undefined) return byId === self ? undefined : byId;
    const loose = looseWords(ref);
    const hits = words.flatMap((text, index) =>
      text && index !== self && looseWords(text) === loose ? [index] : []
    );
    return hits.length === 1 ? hits[0] : undefined;
  };
  const links: ListLinks = { parents: new Map(), unresolved: new Map(), plans: new Map() };
  const link = (parent: number, child: number): void => {
    links.parents.set(child, (links.parents.get(child) ?? new Set<number>()).add(parent));
  };
  raws.forEach((raw, index) => {
    if (!raw) return;
    const ref = parentRef(raw);
    if (ref !== undefined) {
      const target = resolveParent(ref, index);
      if (target !== undefined) link(target, index);
      else links.unresolved.set(index, ref);
    }
    let refs = false;
    const plan: ChildPlan = childEntries(raw).list.map((entry) => {
      const target = typeof entry === "string" ? idIndex.get(entry.trim()) : undefined;
      if (target === undefined || target === index) return { literal: entry };
      link(index, target);
      refs = true;
      return target;
    });
    if (refs) links.plans.set(index, plan);
  });
  return links;
}

/** One parent per child, or the link is broken: two parents, a wordless end, a circle. */
function treeParents(
  parents: ListLinks["parents"],
  words: ReadonlyArray<string | undefined>
): { parentOf: Map<number, number>; broken: Set<number> } {
  const broken = new Set<number>();
  const parentOf = new Map<number, number>();
  for (const [child, set] of parents) {
    const [parent] = [...set];
    if (set.size > 1 || !words[child] || !words[parent!]) broken.add(child);
    else parentOf.set(child, parent!);
  }
  for (const start of [...parentOf.keys()]) {
    const path = new Set<number>([start]);
    for (
      let node = parentOf.get(start);
      node !== undefined && !path.has(node);
      node = parentOf.get(node)
    )
      path.add(node);
    // The walk ended on `start` itself: every node on it is in the circle.
    const last = [...path].at(-1)!;
    if (parentOf.get(last) !== start) continue;
    for (const member of path) {
      broken.add(member);
      parentOf.delete(member);
    }
  }
  return { parentOf, broken };
}

/**
 * Trees the model wrote as links between the items of one list — `{id:
 * "root", text}` + `{text, parent: "root"}`, or `{id: "root", children:
 * ["a", "b"]}` naming other items' ids — become ONE `{mindmap, children}`
 * item each, at the root's place. A link names an item by its exact id (a
 * `parent` also by its words, as every op reference does); `children`
 * strings that are no item's id stay node words, as in the shorthand. Links
 * that do not make a tree (two parents, a circle, a wordless item) leave
 * their items plain, and a note says how a mind map is sent.
 */
export function linkListTrees(list: unknown[], where: string): LinkedList {
  const raws = list.map((item) => (isRecord(item) ? item : undefined));
  const rawIds = raws.map((raw) =>
    raw && typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : undefined
  );
  // An id two items share names neither.
  const idAt = rawIds.map((id) =>
    id !== undefined && rawIds.indexOf(id) === rawIds.lastIndexOf(id) ? id : undefined
  );
  const words = raws.map((raw) => (raw ? nodeWords(raw) : undefined));
  const { parents, unresolved, plans } = collectLinks(raws, idAt, words);
  if (parents.size === 0 && unresolved.size === 0)
    return { items: list, deferred: [], notes: [], ids: [], edges: [] };
  const { parentOf, broken } = treeParents(parents, words);

  const kids = new Map<number, number[]>();
  for (const [child, parent] of [...parentOf].sort((a, b) => a[0] - b[0]))
    kids.set(parent, [...(kids.get(parent) ?? []), child]);
  const build = (
    index: number,
    members: number[]
  ): { text: string; id?: string; children?: unknown[] } => {
    members.push(index);
    const plan =
      plans.get(index) ?? childEntries(raws[index]!).list.map((literal) => ({ literal }));
    const children: unknown[] = [];
    for (const entry of plan) {
      if (typeof entry !== "number") children.push(entry.literal);
      else if (parentOf.get(entry) === index) children.push(build(entry, members));
    }
    // Children by their own `parent` key, in list order after the ones named in `children`.
    for (const child of kids.get(index) ?? [])
      if (!plan.includes(child)) children.push(build(child, members));
    return {
      text: words[index]!,
      ...(idAt[index] ? { id: idAt[index] } : {}),
      ...(children.length > 0 ? { children } : {})
    };
  };

  const replaced = new Map<number, unknown>();
  const taken = new Set<number>();
  const deferred: Raw[] = [];
  const notes: string[] = [];
  raws.forEach((raw, index) => {
    const ref = unresolved.get(index);
    if (!raw || parentOf.has(index) || taken.has(index) || (!kids.has(index) && ref === undefined))
      return;
    const members: number[] = [];
    const node = build(index, members);
    for (const member of members) taken.add(member);
    if (ref !== undefined) {
      // Its parent is not in this list: added under it on the board, by the ops plane.
      deferred.push({
        ...without(raw, [...PARENT_KEYS, ...MIND_CHILD_KEYS]),
        ...(node.children ? { children: node.children } : {}),
        parent: ref
      });
      return;
    }
    replaced.set(index, {
      mindmap: node.text,
      ...(node.id ? { id: node.id } : {}),
      children: node.children
    });
    // The words, ids and links all arrive (the outline shows the map); only a sent look or place gives way.
    if (members.some((member) => LOOK_KEYS.some((key) => raws[member]![key] !== undefined))) {
      notes.push(
        `${where}: the ${members.length} items linked by parent/children are ONE mind map "${node.text}" — its layout and branch colors ` +
          `replace the sent colors/positions; add a node: ${WHITEBOARD_MIND_NODE_OP}`
      );
    }
  });
  if (broken.size > 0) {
    const named = [...broken].map((index) =>
      JSON.stringify(idAt[index] ?? words[index] ?? `item ${index + 1}`)
    );
    notes.push(
      `${where}: items ${named.slice(0, 5).join(", ")}${named.length > 5 ? " …" : ""} link to two parents, in a circle, or without words, ` +
        `so they stay plain items — a mind map is ONE element ${WHITEBOARD_MIND_MAP_FORM}`
    );
  }
  const items = list.flatMap((item, index) =>
    replaced.has(index) ? [replaced.get(index)] : taken.has(index) ? [] : [item]
  );
  const ids = [...taken].flatMap((index) => idAt[index] ?? []);
  const edges = [...parentOf].flatMap(([child, parent]): Array<[string, string]> => {
    const [from, to] = [idAt[parent], idAt[child]];
    return from && to && taken.has(child) ? [[from, to]] : [];
  });
  return { items, deferred, notes, ids, edges };
}
