/**
 * Whiteboard edits for a board the user is ALSO editing live. One rule: the
 * model never deletes by omission. A full spec on update merges per frame and
 * per element (by id, else by name / identical content); a frame or element
 * goes away only when asked (`remove: true`, or a `remove` op). Both entry
 * points — `mergeWhiteboardSpec` and `applyWhiteboardOps` — run through the
 * same primitives below, so the two can never drift apart.
 */

import { asScalarString } from "../utils/unknown-record.js";
import { removeConnector, upsertConnector } from "./whiteboard-connector-edit.js";
import { mergeLook } from "./whiteboard-design.js";
import {
  commentCuts,
  connectorCuts,
  connectorName,
  cutNotes,
  frameCuts
} from "./whiteboard-field-cuts.js";
import { coerceWhiteboardInput } from "./whiteboard-input-coerce.js";
import {
  boardOwner,
  findOwnedElement,
  isBoardOwner,
  type ElementOwner
} from "./whiteboard-owners.js";
import { elementBoardRect, elementBounds } from "./whiteboard-geometry.js";
import { resolveKindChange } from "./whiteboard-kind-change.js";
import {
  boardItemIds,
  boardRefResolver,
  findFrameRef,
  resolveElementRef
} from "./whiteboard-refs.js";
import { contentText, expandBoxShorthand, expandElementShorthand } from "./whiteboard-shorthand.js";
import { flowFrames, flowSlot, growFrameToContent } from "./whiteboard-flow-layout.js";
import { normalizeComments } from "./whiteboard-spec-annotations.js";
import { claimElementIds } from "./whiteboard-spec-frames.js";
import {
  elementWords,
  hasMadeUpId,
  normalizeBox,
  normalizeElement,
  normalizeWhiteboardSpec,
  uniqueElementId,
  WHITEBOARD_LIMITS,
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

function isRaw(value: unknown): value is Raw {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseRaw(input: unknown): Raw {
  const coerced = coerceWhiteboardInput(input);
  return isRaw(coerced) ? coerced : {};
}

function wantsRemoval(raw: Raw): boolean {
  return raw.remove === true || raw.delete === true || raw.deleted === true;
}

function frameName(owner: ElementOwner): string {
  return "name" in owner && typeof owner.name === "string" ? owner.name : owner.id;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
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
    const rawBox = isRaw(raw.box) ? raw.box : undefined;
    if (rawBox?.x === undefined && rawBox?.y === undefined) {
      // No position: provisionally under the lowest frame; `result()` flows it into rows.
      const lowest = this.spec.frames.reduce(
        (bottom, item) => Math.max(bottom, item.box.y + item.box.height),
        0
      );
      frame.box = { ...frame.box, x: 40, y: lowest + (lowest > 0 ? 60 : 40) };
      this.unplacedFrames.add(frame);
    } else if (rawBox?.y === undefined) {
      const lowest = this.spec.frames.reduce(
        (bottom, item) => Math.max(bottom, item.box.y + item.box.height),
        0
      );
      frame.box = { ...frame.box, y: lowest + (lowest > 0 ? 60 : 40) };
    }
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
    this.dropReferences(new Set([frame.id, ...frame.elements.map((element) => element.id)]));
  }

  /** Connectors, pins, votes, and reactions never point at something that is gone. */
  dropReferences(ids: ReadonlySet<string>): void {
    if (this.spec.connectors) {
      this.spec.connectors = this.spec.connectors.filter(
        (item) =>
          !(item.from !== undefined && ids.has(item.from)) &&
          !(item.to !== undefined && ids.has(item.to))
      );
    }
    if (this.spec.comments) {
      this.spec.comments = this.spec.comments.filter(
        (item) =>
          !(item.anchor.elementId && ids.has(item.anchor.elementId)) &&
          !(!item.anchor.elementId && item.anchor.frameId && ids.has(item.anchor.frameId))
      );
    }
    if (this.spec.reactions) {
      for (const id of ids) delete this.spec.reactions[id];
    }
    if (this.spec.votes) {
      for (const id of ids) delete this.spec.votes[id];
    }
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

  /**
   * Input without a known id that re-sends an existing element — the same
   * words (any worded kind), or a wordless shape at the same box — updates it
   * instead of duplicating it. So re-sending a whole board to move things is
   * idempotent; only a kind the re-send NAMES changes the matched one
   * (`resolveKindChange`). Each existing element matches once per edit, and
   * never one this edit added.
   */
  private matchByContent(frame: ElementOwner, raw: Raw): number {
    const expanded = expandElementShorthand(raw) as Raw;
    const free = (element: WhiteboardElement) => !this.touched.has(element.id);
    const words = contentText(expanded.content ?? expanded.title)
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (words) {
      const sameWords = (element: WhiteboardElement) =>
        free(element) && elementWords(element).replace(/\s+/g, " ").trim().toLowerCase() === words;
      const sameKind = frame.elements.findIndex(
        (element) => element.kind === expanded.kind && sameWords(element)
      );
      return sameKind >= 0 ? sameKind : frame.elements.findIndex(sameWords);
    }
    if (expanded.kind === "shape" && isRaw(expanded.box)) {
      const box = normalizeBox(expanded.box, { x: 0, y: 0, width: 0, height: 0 });
      return frame.elements.findIndex(
        (element) => free(element) && element.kind === "shape" && same(element.box, box)
      );
    }
    return -1;
  }

  upsertElement(frame: ElementOwner, value: unknown, index = 0): void {
    if (!isRaw(value)) return;
    const hasId = typeof value.id === "string" && value.id.trim().length > 0;
    const found = hasId ? this.findElement(value.id) : undefined;
    // An id that is not on the board (a stale or invented one) falls back to the words.
    const localIndex = found
      ? found.owner.id === frame.id
        ? found.index
        : -1
      : this.matchByContent(frame, value);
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
    const where = board ? "the board" : `frame "${frameName(frame)}"`;
    if (this.budgeted && frame.elements.length >= cap) {
      this.errors.push(`${where}: already has ${cap} elements`);
      return undefined;
    }
    const reasons: string[] = [];
    const element = normalizeElement(value, index, reasons, {
      frameWidth: frame.box.width,
      placed: frame.elements,
      paper: this.spec.board.color
    });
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
    const reasons: string[] = [];
    const commit = (next: WhiteboardElement | null) => {
      this.dropped.push(
        ...reasons.map((reason) => reason.replace(/^element \d+/, () => `element "${previous.id}"`))
      );
      if (!next || same(next, previous)) return;
      frame.elements[index] = next;
      this.changes.elementsUpdated += 1;
    };
    const kindChange = resolveKindChange(previous, value);
    if (typeof kindChange === "object") {
      commit(normalizeElement(kindChange, index, reasons));
      return;
    }
    if (kindChange) this.dropped.push(kindChange);
    const keepsText =
      previous.kind === "text" &&
      value.text === undefined &&
      value.content === undefined &&
      value.bullets === undefined &&
      value.numbered === undefined;
    const expanded = expandElementShorthand({
      kind: previous.kind,
      ...(keepsText ? { content: previous.content } : {}),
      ...value
    }) as Raw;
    const merged: Raw = { ...previous, ...expanded, id: previous.id, kind: previous.kind };
    if ("box" in previous) {
      merged.box = isRaw(expanded.box) ? { ...previous.box, ...expanded.box } : previous.box;
    }
    // A literal value replaces the tweak binding that painted it.
    if ("color" in expanded && !("colorTweak" in expanded)) delete merged.colorTweak;
    if ("fontSize" in expanded && !("sizeTweak" in expanded)) delete merged.sizeTweak;
    if ("fill" in expanded && !("fillTweak" in expanded)) delete merged.fillTweak;
    commit(normalizeElement(merged, index, reasons));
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
      this.errors.push(
        `${isBoardOwner(target) ? "the board" : `frame "${frameName(target)}"`}: already has ${cap} elements`
      );
      return undefined;
    }
    const [element] = from.elements.splice(index, 1);
    if (!element) return undefined;
    if (element.kind !== "stroke" && !positioned) {
      const onBoard = elementBoardRect(from, element);
      const slot = isBoardOwner(target)
        ? { x: onBoard.x, y: onBoard.y }
        : flowSlot(target.elements, target.box.width, {
            width: element.box.width,
            height: element.box.height
          });
      element.box = { ...element.box, x: slot.x, y: slot.y };
    }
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
    if (removed) this.dropReferences(new Set([removed.id]));
  }
}

/**
 * Merge a model's full-or-partial spec onto the saved board. Omitted frames,
 * elements, and frame keys all stay; `notes: ""` clears; `remove: true` on a
 * frame or element deletes it. Tweaks merge per id.
 */
export function mergeWhiteboardSpec(
  previous: WhiteboardSpec,
  incomingRaw: unknown
): WhiteboardEditResult {
  const raw = parseRaw(incomingRaw);
  const session = new WhiteboardEditSession(previous);
  // Frames, elements and comments are not merged from this reading, so it reports nothing on them.
  const { spec: incoming, dropped } = normalizeWhiteboardSpec({
    ...raw,
    frames: [],
    elements: [],
    comments: []
  });
  session.dropped.push(...dropped);

  if (raw.title !== undefined) session.spec.title = incoming.title;
  if (isRaw(raw.board)) {
    session.spec.board = {
      color: raw.board.color === undefined ? previous.board.color : incoming.board.color,
      ...mergeLook(previous.board, incoming.board, raw.board)
    };
  }
  if (Array.isArray(raw.tweaks)) {
    const byId = new Map(session.spec.tweaks.map((tweak) => [tweak.id, tweak]));
    for (const tweak of incoming.tweaks) byId.set(tweak.id, { ...byId.get(tweak.id), ...tweak });
    session.spec.tweaks = [...byId.values()];
  }

  const frameValues = Array.isArray(raw.frames) ? raw.frames : [];
  for (const value of frameValues) {
    if (!isRaw(value)) continue;
    const frame =
      session.findFrame(value.id) ??
      (value.id === undefined ? session.findFrame(value.name) : undefined);
    if (wantsRemoval(value)) {
      if (frame) session.removeFrame(frame);
      else session.errors.push(`remove: no frame "${asScalarString(value.id ?? value.name)}"`);
    } else if (frame) {
      session.patchFrame(frame, value);
    } else {
      session.addFrame(value);
    }
  }
  // Free board items merge by id (or identical content) like frame elements.
  for (const [index, value] of (Array.isArray(raw.elements) ? raw.elements : []).entries()) {
    session.upsertElement(boardOwner(session.spec, true), value, index);
  }
  for (const value of Array.isArray(raw.connectors) ? raw.connectors : []) {
    if (!isRaw(value)) continue;
    if (wantsRemoval(value)) session.disconnect(value);
    else session.connect(value);
  }
  return session.result();
}
