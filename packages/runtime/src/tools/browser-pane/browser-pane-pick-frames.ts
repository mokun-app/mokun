/**
 * Where the pointer really is when it is over an iframe the main document's
 * hit test cannot enter. The browser's own hit test (`DOM.getNodeForLocation`)
 * crosses every frame that shares the page's process, same-origin or not;
 * a frame in a process of its own (`--site-per-process`) answers only with its
 * `<iframe>`, so the walk continues in that frame's own CDP session with the
 * point converted into the frame's content box (transforms included, from the
 * box-model quads). A step that fails ends the walk at the iframe it reached.
 */

import type { BrowserContext, CDPSession, Frame, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** What picking needs of the active tab. */
export interface PickScope {
  cdp: CDPSession;
  page: Page;
  context: BrowserContext;
}

export interface PickBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** top-level viewport px = `x` / `y` + `scale` × the session's own viewport px. */
export interface ViewportMap {
  x: number;
  y: number;
  scale: number;
}

/** An iframe element passed on the way, in the session and frame that holds it. */
export interface FrameHop {
  cdp: CDPSession;
  backendNodeId: number;
  frameId: string;
}

export interface InnerTarget {
  cdp: CDPSession;
  backendNodeId: number;
  /** The frame the node lives in. */
  frameId: string;
  tag: string;
  /** The node is an iframe no deeper hit test could enter. */
  isFrame: boolean;
  /** Border box in `cdp`'s own viewport. */
  box: PickBox;
  toTop: ViewportMap;
  /** Out-of-process iframes entered, outermost first. */
  hops: FrameHop[];
}

/**
 * Frames followed from the top document (each out-of-process step is one).
 * @provenance cap
 */
const MAX_FRAME_DEPTH = 8;

const IDENTITY: ViewportMap = { x: 0, y: 0, scale: 1 };

export function isFrameTag(tag: string): boolean {
  return tag === "iframe" || tag === "frame";
}

interface FrameSession {
  cdp: CDPSession;
  frameId: string;
}

/** Sessions of the tab's out-of-process frames; the page session serves all others. */
class FrameSessions {
  private readonly known = new Map<Frame, Promise<FrameSession | null>>();

  async forFrameId(scope: PickScope, frameId: string): Promise<FrameSession | null> {
    const main = scope.page.mainFrame();
    const frames = scope.page.frames();
    for (const [frame, opened] of this.known) {
      if (frames.includes(frame)) continue;
      this.known.delete(frame);
      void closeSession(opened);
    }
    for (const frame of frames) {
      if (frame === main) continue;
      let opened = this.known.get(frame);
      if (!opened) {
        opened = openSession(scope.context, frame);
        this.known.set(frame, opened);
      }
      const session = await opened;
      if (!session) this.known.delete(frame);
      else if (session.frameId === frameId) return session;
    }
    return null;
  }

  reset(): void {
    for (const opened of this.known.values()) void closeSession(opened);
    this.known.clear();
  }
}

async function closeSession(opened: Promise<FrameSession | null>): Promise<void> {
  try {
    await (await opened)?.cdp.detach();
  } catch (error) {
    // The frame took its session with it.
    noteSuppressedError("browser-pane-pick-frames.detach", error, "probe");
  }
}

async function openSession(context: BrowserContext, frame: Frame): Promise<FrameSession | null> {
  try {
    const cdp = await context.newCDPSession(frame);
    const tree = await cdp.send("Page.getFrameTree");
    return { cdp, frameId: tree.frameTree.frame.id };
  } catch (error) {
    noteSuppressedError("browser-pane-pick-frames.session", error, "probe");
    return null;
  }
}

/** What one picking run keeps between calls, per tab (keyed by its page session). */
export interface PickState {
  frames: FrameSessions;
  /** Sessions whose document holds an outline. */
  lit: Set<CDPSession>;
  /** Bumped by every call that supersedes unfinished work. */
  epoch: number;
}

const STATES = new WeakMap<CDPSession, PickState>();

export function pickState(cdp: CDPSession): PickState {
  let state = STATES.get(cdp);
  if (!state) {
    state = { frames: new FrameSessions(), lit: new Set(), epoch: 0 };
    STATES.set(cdp, state);
  }
  return state;
}

function quadBounds(quad: number[]): PickBox {
  const xs = [quad[0], quad[2], quad[4], quad[6]].map((value) => value ?? 0);
  const ys = [quad[1], quad[3], quad[5], quad[7]].map((value) => value ?? 0);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

interface NodeAt {
  backendNodeId: number;
  frameId: string;
  tag: string;
  /** Set when the node is an iframe: the frame inside it. */
  childFrameId?: string;
}

async function nodeAt(cdp: CDPSession, x: number, y: number): Promise<NodeAt | null> {
  let located: { backendNodeId: number; frameId: string };
  try {
    located = await cdp.send("DOM.getNodeForLocation", { x: Math.round(x), y: Math.round(y) });
  } catch (error) {
    noteSuppressedError("browser-pane-pick-frames.locate", error, "probe");
    return null;
  }
  const { node } = await cdp.send("DOM.describeNode", { backendNodeId: located.backendNodeId });
  return {
    backendNodeId: located.backendNodeId,
    frameId: located.frameId,
    tag: node.localName,
    ...(isFrameTag(node.localName) && node.frameId ? { childFrameId: node.frameId } : {})
  };
}

interface Boxes {
  border: PickBox;
  content: PickBox;
  /** Layout width: the ratio to the border quad is the element's scale. */
  layoutWidth: number;
}

async function boxesOf(cdp: CDPSession, backendNodeId: number): Promise<Boxes | null> {
  try {
    const { model } = await cdp.send("DOM.getBoxModel", { backendNodeId });
    return {
      border: quadBounds(model.border),
      content: quadBounds(model.content),
      layoutWidth: model.width
    };
  } catch (error) {
    noteSuppressedError("browser-pane-pick-frames.box", error, "probe");
    return null;
  }
}

interface Level {
  cdp: CDPSession;
  x: number;
  y: number;
  toTop: ViewportMap;
  hops: FrameHop[];
}

function targetOf(level: Level, node: NodeAt, border: PickBox): InnerTarget {
  return {
    cdp: level.cdp,
    backendNodeId: node.backendNodeId,
    frameId: node.frameId,
    tag: node.tag,
    isFrame: node.childFrameId !== undefined,
    box: border,
    toTop: level.toTop,
    hops: level.hops
  };
}

/** The level inside an out-of-process iframe at `node`, or null when it cannot be entered. */
async function enter(
  scope: PickScope,
  frames: FrameSessions,
  level: Level,
  node: NodeAt,
  boxes: Boxes
): Promise<Level | null> {
  if (!node.childFrameId || boxes.layoutWidth <= 0) return null;
  const child = await frames.forFrameId(scope, node.childFrameId);
  if (!child) return null;
  const scale = boxes.border.width / boxes.layoutWidth;
  if (!(scale > 0)) return null;
  return {
    cdp: child.cdp,
    x: (level.x - boxes.content.left) / scale,
    y: (level.y - boxes.content.top) / scale,
    toTop: {
      x: level.toTop.x + level.toTop.scale * boxes.content.left,
      y: level.toTop.y + level.toTop.scale * boxes.content.top,
      scale: level.toTop.scale * scale
    },
    hops: [
      ...level.hops,
      { cdp: level.cdp, backendNodeId: node.backendNodeId, frameId: node.frameId }
    ]
  };
}

/**
 * The innermost element at a top-level viewport point, through nested and
 * out-of-process frames; the deepest iframe reached when it cannot go on, and
 * null when nothing was found at all.
 */
export async function resolveInnerTarget(
  scope: PickScope,
  x: number,
  y: number
): Promise<InnerTarget | null> {
  const state = pickState(scope.cdp);
  let level: Level = { cdp: scope.cdp, x, y, toTop: IDENTITY, hops: [] };
  let reached: InnerTarget | null = null;
  try {
    for (let depth = 0; depth < MAX_FRAME_DEPTH; depth += 1) {
      const node = await nodeAt(level.cdp, level.x, level.y);
      const boxes = node ? await boxesOf(level.cdp, node.backendNodeId) : null;
      if (!node || !boxes) return reached;
      reached = targetOf(level, node, boxes.border);
      if (!reached.isFrame) return reached;
      const inside = await enter(scope, state.frames, level, node, boxes);
      if (!inside) return reached;
      level = inside;
    }
  } catch (error) {
    noteSuppressedError("browser-pane-pick-frames.resolve", error, "best-effort");
    state.frames.reset();
  }
  return reached;
}

/** A box of the target's own viewport, in top-level viewport px. */
export function boxInTop(box: PickBox, toTop: ViewportMap): PickBox {
  return {
    left: toTop.x + toTop.scale * box.left,
    top: toTop.y + toTop.scale * box.top,
    width: toTop.scale * box.width,
    height: toTop.scale * box.height
  };
}

/** The iframe elements between a session's root frame and `frameId`, outermost first. */
async function ownersWithin(cdp: CDPSession, frameId: string): Promise<number[]> {
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const parents = new Map<string, string>();
  const walk = (tree: typeof frameTree): void => {
    for (const child of tree.childFrames ?? []) {
      parents.set(child.frame.id, tree.frame.id);
      walk(child);
    }
  };
  walk(frameTree);
  const owners: number[] = [];
  for (let id: string | undefined = frameId; id && parents.has(id); id = parents.get(id)) {
    const owner = await cdp.send("DOM.getFrameOwner", { frameId: id });
    owners.unshift(owner.backendNodeId);
  }
  return owners;
}

/** Every iframe element from the top document down to the target's frame, outermost first. */
export async function frameOwnerChain(
  target: InnerTarget
): Promise<Array<{ cdp: CDPSession; backendNodeId: number }>> {
  const chain: Array<{ cdp: CDPSession; backendNodeId: number }> = [];
  for (const hop of target.hops) {
    for (const backendNodeId of await ownersWithin(hop.cdp, hop.frameId)) {
      chain.push({ cdp: hop.cdp, backendNodeId });
    }
    chain.push({ cdp: hop.cdp, backendNodeId: hop.backendNodeId });
  }
  for (const backendNodeId of await ownersWithin(target.cdp, target.frameId)) {
    chain.push({ cdp: target.cdp, backendNodeId });
  }
  return chain;
}
