/**
 * Mind-map trees written as links between the items of ONE list: `parent`
 * keys, or `children` naming the ids of other items. Only structure the model
 * wrote is read. Browser-safe.
 */

import { isRecord } from "../utils/unknown-record.js";
import { WHITEBOARD_MIND_MAP_FORM, WHITEBOARD_MIND_NODE_OP } from "./whiteboard-element-forms.js";
import { childEntries, looseWords, MIND_CHILD_KEYS, nodeWords } from "./whiteboard-mindmap-read.js";

type Raw = Record<string, unknown>;

/** Keys that link an item to its parent item. */
const PARENT_KEYS = ["parent", "parentId", "parent_id", "under"];
/** Keys of an item's own look and place — given way to the map's layout when it becomes a node. */
const LOOK_KEYS = ["color", "fill", "shape", "x", "y", "w", "h", "width", "height", "box"];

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

/** What the linked nodes of one list are built from. */
interface LinkSource {
  raws: ReadonlyArray<Raw | undefined>;
  words: ReadonlyArray<string | undefined>;
  idAt: ReadonlyArray<string | undefined>;
  plans: ListLinks["plans"];
  parentOf: ReadonlyMap<number, number>;
  kids: ReadonlyMap<number, number[]>;
}

/** The tree rooted at item `index`; every item in it is added to `members`. */
function buildLinkedNode(
  source: LinkSource,
  index: number,
  members: number[]
): { text: string; id?: string; children?: unknown[] } {
  const { raws, words, idAt, plans, parentOf, kids } = source;
  members.push(index);
  const plan = plans.get(index) ?? childEntries(raws[index]!).list.map((literal) => ({ literal }));
  const children: unknown[] = [];
  for (const entry of plan) {
    if (typeof entry !== "number") children.push(entry.literal);
    else if (parentOf.get(entry) === index) children.push(buildLinkedNode(source, entry, members));
  }
  // Children by their own `parent` key, in list order after the ones named in `children`.
  for (const child of kids.get(index) ?? [])
    if (!plan.includes(child)) children.push(buildLinkedNode(source, child, members));
  return {
    text: words[index]!,
    ...(idAt[index] ? { id: idAt[index] } : {}),
    ...(children.length > 0 ? { children } : {})
  };
}

/** Why some linked items stayed plain, and how a mind map is sent. */
function brokenLinksNote(
  where: string,
  broken: ReadonlySet<number>,
  words: ReadonlyArray<string | undefined>,
  idAt: ReadonlyArray<string | undefined>
): string {
  const named = [...broken].map((index) =>
    JSON.stringify(idAt[index] ?? words[index] ?? `item ${index + 1}`)
  );
  return (
    `${where}: items ${named.slice(0, 5).join(", ")}${named.length > 5 ? " …" : ""} link to two parents, in a circle, or without words, ` +
    `so they stay plain items — a mind map is ONE element ${WHITEBOARD_MIND_MAP_FORM}`
  );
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
  const source: LinkSource = { raws, words, idAt, plans, parentOf, kids };
  const replaced = new Map<number, unknown>();
  const taken = new Set<number>();
  const deferred: Raw[] = [];
  const notes: string[] = [];
  raws.forEach((raw, index) => {
    const ref = unresolved.get(index);
    if (!raw || parentOf.has(index) || taken.has(index) || (!kids.has(index) && ref === undefined))
      return;
    const members: number[] = [];
    const node = buildLinkedNode(source, index, members);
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
  if (broken.size > 0) notes.push(brokenLinksNote(where, broken, words, idAt));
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
