/**
 * A mind map from the model's input onto a board: the tree read by
 * `whiteboard-mindmap-read.ts` expands into the same mind nodes and links the
 * editor makes, sized and laid out by `whiteboard-mindmap.ts`, through the
 * ordinary edit session.
 */

import type { WhiteboardEditSession } from "./whiteboard-edit.js";
import { elementBounds, type Point } from "./whiteboard-geometry.js";
import {
  layoutMindMap,
  MIND_BRANCH_COLORS,
  MIND_ROOT_INK,
  mindBranchColor,
  mindChildLinks,
  mindDepth,
  mindLinkLook,
  mindLinkSides,
  mindNodeLook,
  mindNodeSide,
  mindNodeSize,
  mindParent,
  mindRoot,
  nextBranchColor,
  nextBranchSide
} from "./whiteboard-mindmap.js";
import {
  layoutMindTree,
  type MindLayoutNode,
  type MindPlacement
} from "./whiteboard-mindmap-tree-layout.js";
import { looseWords } from "./whiteboard-refs.js";
import {
  MIND_MAX_DEPTH,
  MIND_MAX_NODES,
  parseMindMapInput,
  type MindTree
} from "./whiteboard-mindmap-read.js";
import {
  boardOwner,
  findOwnedElement,
  isBoardOwner,
  ownedElements,
  type ElementOwner
} from "./whiteboard-owners.js";
import { WHITEBOARD_MIND_MAP_FORM } from "./whiteboard-element-forms.js";
import { flowSlot, growFrameToContent } from "./whiteboard-flow-layout.js";
import { elementWords } from "./whiteboard-spec-elements.js";
import { cutNotes, mindNodeCuts } from "./whiteboard-field-cuts.js";
import type { WhiteboardElement, WhiteboardSpec } from "./whiteboard-spec-types.js";

type Raw = Record<string, unknown>;

interface NodeInfo {
  text: string;
  id?: string;
  depth: number;
  color: string;
}

/** The read tree as sized layout nodes, with each node's words, depth and branch color by key. */
function sizedMindTree(tree: MindTree): {
  layoutTree: MindLayoutNode;
  texts: Map<string, NodeInfo>;
} {
  const texts = new Map<string, NodeInfo>();
  let counter = 0;
  const build = (node: MindTree, depth: number, color: string): MindLayoutNode => {
    const key = `n${counter++}`;
    texts.set(key, { text: node.text, ...(node.id ? { id: node.id } : {}), depth, color });
    return {
      id: key,
      ...mindNodeSize(node.text, depth),
      children: node.children.map((child, index) =>
        build(
          child,
          depth + 1,
          depth === 0 ? MIND_BRANCH_COLORS[index % MIND_BRANCH_COLORS.length]! : color
        )
      )
    };
  };
  return { layoutTree: build(tree, 0, MIND_ROOT_INK), texts };
}

/** Put every node on the board, parents first; returns the element id of each layout key. */
function addMindNodes(
  session: WhiteboardEditSession,
  owner: ElementOwner,
  tree: MindLayoutNode,
  map: {
    texts: ReadonlyMap<string, NodeInfo>;
    placements: ReadonlyMap<string, MindPlacement>;
    origin: Point;
    /** Top-left of the laid-out tree, subtracted so the map starts at `origin`. */
    min: Point;
  }
): Map<string, string> {
  const { texts, placements, origin, min } = map;
  const ids = new Map<string, string>();
  const add = (node: MindLayoutNode): void => {
    const placement = placements.get(node.id)!;
    const info = texts.get(node.id)!;
    const id = claimNodeId(session, info.id, info.text);
    const element = session.addElement(owner, {
      ...(id ? { id } : {}),
      kind: "shape",
      shape: "roundRect",
      mind: true,
      radius: 120,
      ...mindNodeLook(info.depth, info.color),
      content: info.text,
      box: {
        x: Math.round(origin.x + placement.x - min.x),
        y: Math.round(origin.y + placement.y - min.y),
        width: placement.width,
        height: placement.height
      }
    });
    if (element) ids.set(node.id, element.id);
    for (const child of node.children) add(child);
  };
  add(tree);
  return ids;
}

/** Connect each parent to its children in the child's branch color. */
function linkMindNodes(
  session: WhiteboardEditSession,
  tree: MindLayoutNode,
  map: {
    texts: ReadonlyMap<string, NodeInfo>;
    placements: ReadonlyMap<string, MindPlacement>;
    ids: ReadonlyMap<string, string>;
  }
): void {
  const { texts, placements, ids } = map;
  const link = (node: MindLayoutNode): void => {
    for (const child of node.children) {
      const from = ids.get(node.id);
      const to = ids.get(child.id);
      const info = texts.get(child.id)!;
      if (from && to)
        session.connect({
          from,
          to,
          ...mindLinkLook(info.depth, info.color),
          ...mindLinkSides(placements.get(child.id)?.side)
        });
      link(child);
    }
  };
  link(tree);
}

/**
 * Add a whole mind map from the model's shorthand into `owner`: nodes sized
 * to their text, laid out around the root, linked by branch-colored curves.
 * `x`/`y` place the map's top-left (owner coordinates); without them it
 * flows under a frame's content, or below everything on the board.
 */
export function addMindMap(
  session: WhiteboardEditSession,
  owner: ElementOwner,
  raw: Raw,
  label = "mindmap"
): string | undefined {
  const { tree, cut, unread, long } = parseMindMapInput(raw);
  if (!tree) {
    session.errors.push(`${label}: a mind map needs a root text — ${WHITEBOARD_MIND_MAP_FORM}`);
    return undefined;
  }
  if (cut > 0)
    session.dropped.push(
      `${label}: ${cut} mind-map node(s) over the ${MIND_MAX_NODES}-node / depth-${MIND_MAX_DEPTH} cap`
    );
  if (unread > 0) {
    session.dropped.push(
      `${label}: ${unread} mind-map item(s) had no words, so they are not on the map — a node is "Words" or {text:"Words", children:[…]}`
    );
  }
  session.dropped.push(...cutNotes(label, long.flatMap(mindNodeCuts)));
  // The topic is already a node of a map on the board: the input extends it, never a twin map.
  const existing = findMindNode(session.spec, tree.text);
  if (existing) return extendMindMap(session, existing, tree);

  const { layoutTree, texts } = sizedMindTree(tree);
  const placements = layoutMindTree(layoutTree, { x: 0, y: 0 });
  const rects = [...placements.values()];
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  const origin = mapOrigin(session.spec, owner, raw, { width: maxX - minX, height: maxY - minY });

  const ids = addMindNodes(session, owner, layoutTree, {
    texts,
    placements,
    origin,
    min: { x: minX, y: minY }
  });
  linkMindNodes(session, layoutTree, { texts, placements, ids });
  if (!isBoardOwner(owner)) growFrameToContent(owner);
  return ids.get(layoutTree.id);
}

/**
 * The id a new node takes: the one the model gave it, when free. An item
 * holding that id with the same words is that item re-sent as a map node —
 * it gives way, so a re-send converts instead of duplicating. Anything else
 * keeps its id, and the node gets a readable one.
 */
function claimNodeId(
  session: WhiteboardEditSession,
  wanted: string | undefined,
  text: string
): string | undefined {
  if (!wanted) return undefined;
  const found = session.findElement(wanted);
  if (!found) return wanted;
  const element: WhiteboardElement = found.owner.elements[found.index]!;
  if (
    (element.kind === "shape" && element.mind) ||
    looseWords(elementWords(element)) !== looseWords(text)
  )
    return undefined;
  session.removeElementAt(found.owner, found.index);
  return wanted;
}

/** A mind node whose words are `text` — a root first, else the shallowest node. */
function findMindNode(spec: WhiteboardSpec, text: string): string | undefined {
  const words = looseWords(text);
  const nodes = ownedElements(spec)
    .map(({ element }) => element)
    .filter(
      (element) =>
        element.kind === "shape" &&
        element.mind === true &&
        looseWords(elementWords(element)) === words
    )
    .map((element) => element.id);
  return nodes.sort((a, b) => mindDepth(spec, a) - mindDepth(spec, b))[0];
}

/**
 * Merge `tree` under the existing node `nodeId`: children are matched by
 * their words, missing ones are added and linked in their branch's color,
 * nothing is removed; then the whole map is laid out again (as the editor
 * does after Tab). Re-sending a map — or `{mindmap: "Risks", children:
 * ["New"]}` naming one branch — is an edit of THAT map.
 */
function extendMindMap(session: WhiteboardEditSession, nodeId: string, tree: MindTree): string {
  const addChildren = (parentId: string, node: MindTree): void => {
    for (const child of node.children) {
      const words = looseWords(child.text);
      const known = mindChildLinks(session.spec, parentId)
        .map((link) => link.to!)
        .find((id) => {
          const found = findOwnedElement(session.spec, id);
          return found !== undefined && looseWords(elementWords(found.element)) === words;
        });
      const childId = known ?? addMindChild(session, parentId, child.text, child.id);
      if (childId) addChildren(childId, child);
    }
  };
  addChildren(nodeId, tree);
  const rootId = mindRoot(session.spec, nodeId);
  const next = layoutMindMap(session.spec, rootId);
  session.spec.frames = next.frames;
  if (next.elements) session.spec.elements = next.elements;
  else delete session.spec.elements;
  if (next.connectors) session.spec.connectors = next.connectors;
  const owner = findOwnedElement(session.spec, rootId)?.owner;
  if (owner) session.fitOwner(owner);
  return nodeId;
}

/** One new node under `parentId`, beside it on its side, linked in its branch color (layout places it next). */
function addMindChild(
  session: WhiteboardEditSession,
  parentId: string,
  text: string,
  wantedId?: string
): string | undefined {
  const parent = findOwnedElement(session.spec, parentId);
  if (!parent || parent.element.kind === "stroke") return undefined;
  const depth = mindDepth(session.spec, parentId) + 1;
  const isRoot = mindParent(session.spec, parentId) === undefined;
  const color = isRoot
    ? nextBranchColor(session.spec, parentId)
    : mindBranchColor(session.spec, parentId);
  const side = isRoot
    ? nextBranchSide(session.spec, parentId)
    : mindNodeSide(session.spec, parentId);
  const size = mindNodeSize(text, depth);
  const box = parent.element.box;
  const id = claimNodeId(session, wantedId, text);
  const element = session.addElement(parent.owner, {
    ...(id ? { id } : {}),
    kind: "shape",
    shape: "roundRect",
    mind: true,
    radius: 120,
    ...mindNodeLook(depth, color),
    content: text,
    box: {
      x: side === "left" ? box.x - 60 - size.width : box.x + box.width + 60,
      y: box.y,
      ...size
    }
  });
  if (!element) return undefined;
  session.connect({
    from: parentId,
    to: element.id,
    ...mindLinkLook(depth, color),
    ...mindLinkSides(side)
  });
  return element.id;
}

/** Top-left of a new map in owner coordinates. */
function mapOrigin(
  spec: WhiteboardSpec,
  owner: ElementOwner,
  raw: Raw,
  size: { width: number; height: number }
): Point {
  const x = typeof raw.x === "number" && Number.isFinite(raw.x) ? raw.x : undefined;
  const y = typeof raw.y === "number" && Number.isFinite(raw.y) ? raw.y : undefined;
  if (x !== undefined && y !== undefined) return { x, y };
  if (!isBoardOwner(owner)) {
    const slot = flowSlot(owner.elements, owner.box.width, size);
    return { x: x ?? slot.x, y: y ?? slot.y };
  }
  // A free map goes below everything already on the board.
  const board = boardOwner(spec);
  const bottoms = [
    ...spec.frames.map((frame) => frame.box.y + frame.box.height),
    ...board.elements.map((element) => {
      const rect = elementBounds(board, element);
      return rect.y + rect.height;
    })
  ];
  const floor = bottoms.length > 0 ? Math.max(...bottoms) + 80 : 40;
  return { x: x ?? 40, y: y ?? floor };
}
