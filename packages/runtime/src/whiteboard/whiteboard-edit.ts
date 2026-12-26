/**
 * Whiteboard edits for a board the user is ALSO editing live. One rule: the
 * model never deletes by omission. A full spec on update merges per frame and
 * per element (by id, else by name / identical content); a frame or element
 * goes away only when asked (`remove: true`, or a `remove` op). Both entry
 * points — `mergeWhiteboardSpec` and `applyWhiteboardOps` — run through the
 * same primitives below, so the two can never drift apart.
 */

import { asScalarString, isRecord } from "../utils/unknown-record.js";
import { removeConnector, upsertConnector } from "./whiteboard-connector-edit.js";
import { mergeLook } from "./whiteboard-design.js";
import {
  commentCuts,
  connectorCuts,
  connectorName,
  cutNotes,
  frameCuts
} from "./whiteboard-field-cuts.js";
import {
  boardOwner,
  findOwnedElement,
  isBoardOwner,
  ownerLabel,
  type ElementOwner
} from "./whiteboard-owners.js";
import { elementBounds } from "./whiteboard-geometry.js";
import {
  matchElementByContent,
  patchedElement,
  readNewElement,
  same,
  slotMovedElement,
  wantsRemoval
} from "./whiteboard-element-edit.js";
import {
  boardItemIds,
  boardRefResolver,
  dropReferences,
  findFrameRef,
  resolveElementRef
} from "./whiteboard-refs.js";
import { expandBoxShorthand } from "./whiteboard-shorthand.js";
import { flowFrames, growFrameToContent, placeNewFrame } from "./whiteboard-flow-layout.js";
import { normalizeComments } from "./whiteboard-spec-annotations.js";
import { claimElementIds } from "./whiteboard-spec-frames.js";
import {
  hasMadeUpId,
  normalizeBox,
  normalizeWhiteboardSpec,
  uniqueElementId,
  WHITEBOARD_LIMITS,
  type WhiteboardComment,
  type WhiteboardElement,
  type WhiteboardFrame,
  type WhiteboardSpec
} from "./whiteboard-spec.js";

export interface WhiteboardChanges {
  framesAdded: number;
  framesUpdated: number;
  framesRemoved: number;
  elementsAdded: number;
  elementsUpdated: number;
  elementsRemoved: number;
}

export interface WhiteboardEditResult {
  spec: WhiteboardSpec;
  changes: WhiteboardChanges;
  /** Input that could not be applied — returned to the model, never silent. */
  errors: string[];
  /** What the normalizer dropped (bad colors, unknown kinds, caps). */
  dropped: string[];
}

type Raw = Record<string, unknown>;

/** A comment pinned to the named item, else to a board point. */
function anchoredComment(
  value: Raw,
  author: "user" | "mokun",
  target: string | undefined,
  isFrame: boolean
): WhiteboardComment | undefined {
  const [comment] = normalizeComments([
    {
      text: value.text,
      author,
      anchor: target
        ? isFrame
          ? { frameId: target, fx: 1, fy: 0 }
          : { elementId: target, fx: 1, fy: 0 }
        : { x: value.x ?? 40, y: value.y ?? 40 }
    }
  ]);
  return comment;
}

/** Mutable working copy the primitives edit in place. */
export class WhiteboardEditSession {
  readonly spec: WhiteboardSpec;
  readonly changes: WhiteboardChanges = {
    framesAdded: 0,
    framesUpdated: 0,
    framesRemoved: 0,
    elementsAdded: 0,
    elementsUpdated: 0,
    elementsRemoved: 0
  };
  readonly errors: string[] = [];
  readonly dropped: string[] = [];
  /** Frames added without a position: placed by `flowFrames` once their sizes are final. */
  private readonly unplacedFrames = new Set<WhiteboardFrame>();
  /** Element ids this edit added or matched by content — never matched by content again. */
  private readonly touched = new Set<string>();

  private readonly budgeted: boolean;

  /** `budgeted: false` for the user's own edits: the add budgets bound the model, not a person drawing. */
  constructor(base: WhiteboardSpec, options: { budgeted?: boolean } = {}) {
    this.spec = structuredClone(base);
    this.budgeted = options.budgeted !== false;
  }

  result(): WhiteboardEditResult {
    if (this.unplacedFrames.size > 0) {
      const board = boardOwner(this.spec);
      const free = board.elements.map((element) => elementBounds(board, element));
      flowFrames(this.spec.frames, (frame) => this.unplacedFrames.has(frame), free);
      this.unplacedFrames.clear();
    }
    return { spec: this.spec, changes: this.changes, errors: this.errors, dropped: this.dropped };
  }

  // MARK: frames

  /** Frame by id, else by name (case-insensitive) — models often say the name. */
  findFrame(ref: unknown): WhiteboardFrame | undefined {
    return findFrameRef(this.spec.frames, ref);
  }

  addFrame(value: Raw): WhiteboardFrame | undefined {
    if (this.budgeted && this.spec.frames.length >= WHITEBOARD_LIMITS.frames) {
      this.errors.push(
        `frame "${asScalarString(value.name ?? value.id)}": board already has ${WHITEBOARD_LIMITS.frames} frames`
      );
      return undefined;
    }
    const raw = expandBoxShorthand(value);
    const {
      spec: probe,
      dropped,
      rejected
    } = normalizeWhiteboardSpec({ board: { color: this.spec.board.color }, frames: [raw] });
    this.dropped.push(...dropped);
    this.errors.push(...rejected);
    const frame = probe.frames[0];
    if (!frame) return undefined;
    const taken = boardItemIds(this.spec);
    if (taken.has(frame.id)) {
      const chosen = typeof raw.id === "string" && raw.id.trim().length > 0;
      if (chosen) {
        this.errors.push(
          `frame id "${frame.id}" is already used on this board — use update_frame, or another id`
        );
        return undefined;
      }
      frame.id = uniqueElementId(frame.id, taken);
    }
    taken.add(frame.id);
    claimElementIds(frame.elements, taken, this.dropped);
    if (placeNewFrame(this.spec.frames, frame, isRecord(raw.box) ? raw.box : undefined))
      this.unplacedFrames.add(frame);
    if (raw.name === undefined) frame.name = `Frame ${this.spec.frames.length + 1}`;
    this.spec.frames.push(frame);
    this.changes.framesAdded += 1;
    this.changes.elementsAdded += frame.elements.length;
    return frame;
  }

  patchFrame(frame: WhiteboardFrame, value: Raw): void {
    const raw = expandBoxShorthand(value);
    const before = structuredClone(frame);
    const { spec: probe } = normalizeWhiteboardSpec({
      frames: [{ ...raw, id: frame.id, elements: [] }]
    });
    const incoming = probe.frames[0]!;
    if (raw.name !== undefined) frame.name = incoming.name;
    if (raw.box !== undefined) frame.box = normalizeBox(raw.box, frame.box);
    if (raw.tweakIds !== undefined) frame.tweakIds = incoming.tweakIds;
    if (typeof raw.notes === "string") frame.notes = incoming.notes ?? ""; // "" clears
    this.dropped.push(...cutNotes(`frame "${frame.name}"`, frameCuts(raw)));
    if (raw.hidden === true) frame.hidden = true;
    else if (raw.hidden === false) delete frame.hidden;
    const look = mergeLook(frame, incoming, raw);
    delete frame.font;
    delete frame.radius;
    delete frame.shadow;
    Object.assign(frame, look);
    if (Array.isArray(raw.elements)) {
      for (const [index, element] of raw.elements.entries())
        this.upsertElement(frame, element, index);
    }
    if (!same({ ...before, elements: [] }, { ...frame, elements: [] }))
      this.changes.framesUpdated += 1;
  }

  removeFrame(frame: WhiteboardFrame): void {
    this.spec.frames = this.spec.frames.filter((item) => item !== frame);
    this.changes.framesRemoved += 1;
    this.changes.elementsRemoved += frame.elements.length;
    dropReferences(this.spec, new Set([frame.id, ...frame.elements.map((element) => element.id)]));
  }

  // MARK: connectors + comments

  /** Resolve an element/frame reference by id, else by frame name or exact text. */
  resolveTarget(ref: unknown): string | undefined {
    return boardRefResolver(this.spec)(ref);
  }

  /** Upsert: an end may name an item (id, frame name, exact text) or be a free board point {x, y}. */
  connect(value: Raw): void {
    const error = upsertConnector(this.spec, value, boardRefResolver(this.spec));
    if (error) {
      this.errors.push(error);
      return;
    }
    // A merged spec's probe has already named the same cut.
    for (const note of cutNotes(connectorName(value), connectorCuts(value)))
      if (!this.dropped.includes(note)) this.dropped.push(note);
  }

  disconnect(value: Raw): void {
    const error = removeConnector(this.spec, value, boardRefResolver(this.spec));
    if (error) this.errors.push(error);
  }

  addComment(value: Raw, author: "user" | "mokun"): void {
    const target = this.resolveTarget(value.on ?? value.id ?? value.frame);
    const isFrame = target !== undefined && this.spec.frames.some((frame) => frame.id === target);
    const comment = anchoredComment(value, author, target, isFrame);
    if (!comment || !comment.text.trim()) {
      this.errors.push("comment: needs text");
      return;
    }
    this.dropped.push(...cutNotes("comment", commentCuts(value)));
    this.spec.comments = [...(this.spec.comments ?? []), comment];
  }

  resolveComment(id: unknown): void {
    const comment = (this.spec.comments ?? []).find((item) => item.id === id);
    if (!comment) this.errors.push(`resolve_comment: no comment "${asScalarString(id)}"`);
    else comment.resolved = true;
  }

  // MARK: elements

  /** Element by id in any frame or among the free board items. */
  findElement(id: unknown): { owner: ElementOwner; index: number } | undefined {
    if (typeof id !== "string" || !id.trim()) return undefined;
    const found = findOwnedElement(this.spec, id.trim());
    return found ? { owner: found.owner, index: found.index } : undefined;
  }

  /**
   * Element by a model's reference — id, else its words, else the readable id
   * its words make (`resolveElementRef`). Ops use this; the editor uses ids.
   */
  findElementRef(
    ref: unknown
  ): { owner: ElementOwner; index: number } | { ambiguous: string[] } | undefined {
    const match = resolveElementRef(this.spec, ref);
    if (match.ambiguous) return { ambiguous: match.ambiguous };
    return match.id ? this.findElement(match.id) : undefined;
  }

  upsertElement(frame: ElementOwner, value: unknown, index = 0): void {
    if (!isRecord(value)) return;
    const hasId = typeof value.id === "string" && value.id.trim().length > 0;
    const found = hasId ? this.findElement(value.id) : undefined;
    // An id that is not on the board (a stale or invented one) falls back to the words.
    const localIndex = found
      ? found.owner.id === frame.id
        ? found.index
        : -1
      : matchElementByContent(frame.elements, value, this.touched);
    if (!found && localIndex >= 0) this.touched.add(frame.elements[localIndex]!.id);
    if (wantsRemoval(value)) {
      if (found) this.removeElementAt(found.owner, found.index);
      else if (localIndex >= 0) this.removeElementAt(frame, localIndex);
      else
        this.errors.push(
          `remove: no element ${hasId ? `"${String(value.id)}"` : "matching that content"}`
        );
      return;
    }
    if (found && found.owner.id !== frame.id) {
      this.patchElementAt(found.owner, found.index, value);
      this.fitOwner(found.owner);
      return;
    }
    if (localIndex >= 0) {
      this.patchElementAt(frame, localIndex, value);
      this.fitOwner(frame);
    } else this.addElement(frame, value, index);
  }

  /** Add into a frame, or onto the board itself (`boardOwner(spec, true)`). */
  addElement(frame: ElementOwner, value: Raw, index = 0): WhiteboardElement | undefined {
    const board = isBoardOwner(frame);
    const cap = board ? WHITEBOARD_LIMITS.freeElements : WHITEBOARD_LIMITS.elementsPerFrame;
    const where = ownerLabel(frame);
    if (this.budgeted && frame.elements.length >= cap) {
      this.errors.push(`${where}: already has ${cap} elements`);
      return undefined;
    }
    const { element, reasons } = readNewElement(frame, value, index, this.spec.board.color);
    if (!element) {
      // The normalizer's reason names what arrived and the form that works.
      const why = reasons.map((reason) => reason.replace(/^element \d+: /, "")).join("; ");
      this.errors.push(`element ${index + 1} on ${where}: ${why}`);
      return undefined;
    }
    this.dropped.push(
      ...reasons.map((reason) =>
        reason.replace(/^element (\d+)/, (_, index: string) => `element ${index} on ${where}`)
      )
    );
    if (this.findElement(element.id)) {
      if (!hasMadeUpId(element)) {
        this.errors.push(`element id "${element.id}" already exists — use update`);
        return undefined;
      }
      element.id = uniqueElementId(element.id, boardItemIds(this.spec));
    }
    frame.elements.push(element);
    this.touched.add(element.id);
    // Content may run past a frame the model never sized: grow it.
    if (!board && element.kind !== "stroke") growFrameToContent(frame);
    this.changes.elementsAdded += 1;
    return element;
  }

  /** Previous element + the fields the model sent → normalized again. A named other kind converts it (`resolveKindChange`). */
  patchElementAt(frame: ElementOwner, index: number, value: Raw): void {
    const previous = frame.elements[index]!;
    const { next, reasons, note } = patchedElement(previous, value, index);
    if (note) this.dropped.push(note);
    this.dropped.push(
      ...reasons.map((reason) => reason.replace(/^element \d+/, () => `element "${previous.id}"`))
    );
    if (!next || same(next, previous)) return;
    frame.elements[index] = next;
    this.changes.elementsUpdated += 1;
  }

  /**
   * Move an element into another frame, or onto the board. Without a new
   * position it keeps its place on the board when freed, and stacks under the
   * target frame's content when moved into one. Returns its new index.
   */
  moveElementTo(
    from: ElementOwner,
    index: number,
    target: ElementOwner,
    positioned: boolean
  ): number | undefined {
    const cap = isBoardOwner(target)
      ? WHITEBOARD_LIMITS.freeElements
      : WHITEBOARD_LIMITS.elementsPerFrame;
    if (this.budgeted && target.elements.length >= cap) {
      this.errors.push(`${ownerLabel(target)}: already has ${cap} elements`);
      return undefined;
    }
    const [element] = from.elements.splice(index, 1);
    if (!element) return undefined;
    if (!positioned) slotMovedElement(from, element, target);
    target.elements.push(element);
    this.touched.add(element.id);
    this.fitOwner(target);
    return target.elements.length - 1;
  }

  /** A frame grows (on every side) to hold what a model edit moved or resized; the board has no edge. */
  fitOwner(owner: ElementOwner): void {
    if (!isBoardOwner(owner)) growFrameToContent(owner);
  }

  removeElementAt(frame: ElementOwner, index: number): void {
    const [removed] = frame.elements.splice(index, 1);
    this.changes.elementsRemoved += 1;
    if (removed) dropReferences(this.spec, new Set([removed.id]));
  }
}
