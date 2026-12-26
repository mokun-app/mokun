/**
 * Who holds an element: a frame, or the board itself. Frames are optional
 * containers (Miro): an item placed outside every frame is a free board item
 * in `spec.elements`, positioned in board coordinates. Everything that walks
 * elements goes through these owners, so frames and the board never need two
 * code paths. Browser-safe.
 */

import type { WhiteboardBox, WhiteboardElement, WhiteboardSpec } from "./whiteboard-spec-types.js";

/** A frame, or the board's free-item layer (origin 0,0). */
export interface ElementOwner {
  id: string;
  box: WhiteboardBox;
  elements: WhiteboardElement[];
  hidden?: boolean;
}

/** The board layer's id: empty, so it can never collide with a frame id. */
export const BOARD_OWNER_ID = "";

/**
 * Flow width for free items placed without a position.
 * @provenance design
 */
const FREE_FLOW_WIDTH = 720;

/**
 * The board's free items as an owner. Pass `writable` before inserting: it
 * makes `spec.elements` exist so pushes land in the spec.
 */
export function boardOwner(spec: WhiteboardSpec, writable = false): ElementOwner {
  if (writable && !spec.elements) spec.elements = [];
  return {
    id: BOARD_OWNER_ID,
    box: { x: 0, y: 0, width: FREE_FLOW_WIDTH, height: 0 },
    elements: spec.elements ?? []
  };
}

export function isBoardOwner(owner: ElementOwner): boolean {
  return owner.id === BOARD_OWNER_ID;
}

/** Every owner in paint order: frames (under), then the board's free items (over). */
export function elementOwners(spec: WhiteboardSpec, writable = false): ElementOwner[] {
  return [...spec.frames, boardOwner(spec, writable)];
}

/** Owners whose items are on screen (hidden frames drop out). */
export function visibleOwners(spec: WhiteboardSpec): ElementOwner[] {
  return elementOwners(spec).filter((owner) => !owner.hidden);
}

export interface OwnedElement {
  owner: ElementOwner;
  element: WhiteboardElement;
  index: number;
}

export function findOwnedElement(spec: WhiteboardSpec, id: string): OwnedElement | undefined {
  for (const owner of elementOwners(spec)) {
    const index = owner.elements.findIndex((element) => element.id === id);
    if (index >= 0) return { owner, element: owner.elements[index]!, index };
  }
  return undefined;
}

/** Every element with its owner (frames first, then free items). */
export function ownedElements(
  spec: WhiteboardSpec,
  options: { visibleOnly?: boolean } = {}
): Array<{ owner: ElementOwner; element: WhiteboardElement }> {
  const owners = options.visibleOnly ? visibleOwners(spec) : elementOwners(spec);
  return owners.flatMap((owner) => owner.elements.map((element) => ({ owner, element })));
}

/** Nothing on the board: no frame, no free item, no line. */
export function boardIsEmpty(spec: WhiteboardSpec): boolean {
  return (
    spec.frames.length === 0 &&
    (spec.elements ?? []).length === 0 &&
    (spec.connectors ?? []).length === 0
  );
}

/**
 * Drop element ids whose frame is also in `ids`: a frame carries its items,
 * so an operation over both (move, align, duplicate) must act on it once.
 */
export function withoutCarried(spec: WhiteboardSpec, ids: ReadonlyArray<string>): string[] {
  const frames = new Set(
    spec.frames.filter((frame) => ids.includes(frame.id)).map((frame) => frame.id)
  );
  if (frames.size === 0) return [...ids];
  return ids.filter((id) => {
    const owner = findOwnedElement(spec, id)?.owner;
    return !owner || !frames.has(owner.id);
  });
}

/** How an owner is named to the model: the board, or a frame by its name. */
export function ownerLabel(owner: ElementOwner): string {
  if (isBoardOwner(owner)) return "the board";
  return `frame "${"name" in owner && typeof owner.name === "string" ? owner.name : owner.id}"`;
}
