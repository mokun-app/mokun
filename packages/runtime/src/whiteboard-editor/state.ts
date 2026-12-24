/**
 * Editor state + history. The spec is the document; everything else is view
 * state. Undo/redo keeps before/after snapshots for the whole session —
 * saving (autosave included) never clears it, and a board merged in from the
 * host is replayed onto, never rolled back.
 */

import type { WhiteboardShapeKind, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { mergeWhiteboard3 } from "../whiteboard/whiteboard-merge3.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { specEqual } from "./spec-equal.js";

export type Tool =
  | "select"
  | "pan"
  | "text"
  | "sticky"
  | "shape"
  | "draw"
  | "frame"
  | "connector"
  | "comment"
  | "mindmap"
  | "table"
  | "card"
  | "emoji";
/** What the pen tool draws: ink, a translucent highlighter, or erasing strokes. */
export type PenMode = "pen" | "highlighter" | "eraser";
export type ShapeKind = WhiteboardShapeKind;
export type SaveStatus = "saved" | "saving" | "dirty" | "error";
export type Change = "spec" | "camera" | "selection" | "ui";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Panels {
  comments: boolean;
  frames: boolean;
  minimap: boolean;
}

export interface EditorState {
  spec: WhiteboardSpec;
  /** Last spec loaded from / saved to the host — the three-way merge base. */
  base: WhiteboardSpec;
  baseRevision: string | undefined;
  selection: string[];
  tool: Tool;
  shape: ShapeKind;
  stickyColor: string;
  penColor: string;
  penMode: PenMode;
  /** Snap positions and sizes to the dot grid (a per-viewer preference). */
  gridSnap: boolean;
  /** Emoji the sticker tool places. */
  emoji: string;
  camera: Camera;
  dirty: boolean;
  saveStatus: SaveStatus;
  saveMessage: string | undefined;
  /** Items both sides changed in the last merge (mine kept). */
  conflicts: string[];
  activeCommentId: string | undefined;
  panels: Panels;
  presenting: number | undefined;
  voting: boolean;
  timer: { endsAt: number; total: number } | undefined;
  editingId: string | undefined;
  readOnly: boolean;
  toast: { text: string; at: number } | undefined;
}

export const MIN_ZOOM = 0.1; // @provenance design
export const MAX_ZOOM = 3; // @provenance design
const HISTORY_LIMIT = 100; // @provenance cap
// Edits with one coalesce key inside this window join a single undo step.
// @provenance design
const COALESCE_MS = 900;

export interface CommitOptions {
  /** Quick successive commits with the same key (a slider, typing a color) share one undo step. */
  coalesceKey?: string;
  selection?: string[];
  /** One gesture made two changes (Alt-drag: copy, then move) — one undo step. */
  joinPrevious?: boolean;
  /**
   * Fold this change and every step since `historyMark()` returned this
   * mark into one step — abandoning an item just created joins its creation.
   * Undefined (or a mark no longer in history) commits a step of its own.
   */
  joinSince?: number | undefined;
}

/** One undo step: the document before and after it. */
interface HistoryStep {
  mark: number;
  before: WhiteboardSpec;
  after: WhiteboardSpec;
}

/**
 * Carry the change `from → to` onto `current`. Exact when the board is still
 * `from`; after an external replace (Mokun's merged edits) it is the same
 * three-way merge the save path uses, so undo never drops their work.
 */
function replay(from: WhiteboardSpec, to: WhiteboardSpec, current: WhiteboardSpec): WhiteboardSpec {
  if (specEqual(current, from)) return to;
  return mergeWhiteboard3(from, to, current).spec;
}

export class EditorStore {
  state: EditorState;
  private past: HistoryStep[] = [];
  private future: HistoryStep[] = [];
  private nextMark = 1;
  private coalesce: { key: string; at: number; mark: number } | undefined;
  private readonly listeners = new Set<(state: EditorState, change: Change) => void>();

  constructor(initial: EditorState) {
    this.state = initial;
  }

  subscribe(listener: (state: EditorState, change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(change: Change): void {
    for (const listener of this.listeners) listener(this.state, change);
  }

  /** View-state update (no history, no dirty). */
  set(patch: Partial<EditorState>, change: Change = "ui"): void {
    this.state = { ...this.state, ...patch };
    this.emit(change);
  }

  /** The latest undo step, for a later `joinSince` (undefined with no history). */
  historyMark(): number | undefined {
    return this.past.at(-1)?.mark;
  }

  /**
   * Document change: record an undo step, mark dirty, re-render. A spec equal
   * to the current one changes nothing (no step, no save) — returns false.
   * A joined step that brings the board back to where it started vanishes.
   */
  commit(next: WhiteboardSpec, options: CommitOptions = {}): boolean {
    if (this.state.readOnly) return false;
    const current = this.state.spec;
    if (specEqual(next, current)) {
      if (options.selection) this.set({ selection: options.selection }, "selection");
      return false;
    }
    const now = Date.now();
    const top = this.past.at(-1);
    const coalesced =
      options.coalesceKey !== undefined &&
      this.coalesce?.key === options.coalesceKey &&
      this.coalesce.mark === top?.mark &&
      now - this.coalesce.at < COALESCE_MS;
    const joinFrom =
      options.joinSince ?? (options.joinPrevious || coalesced ? top?.mark : undefined);
    const index =
      joinFrom === undefined ? -1 : this.past.findIndex((step) => step.mark === joinFrom);
    let before = current;
    if (index >= 0) {
      // Undo the joined steps back from here: their start is the new step's start.
      for (const step of this.past.splice(index).reverse())
        before = replay(step.after, step.before, before);
    }
    const mark = this.nextMark++;
    const vanished = index >= 0 && specEqual(before, next);
    if (!vanished) {
      this.past.push({ mark, before, after: next });
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
    }
    this.coalesce =
      options.coalesceKey !== undefined && !vanished
        ? { key: options.coalesceKey, at: now, mark }
        : undefined;
    this.future = [];
    this.state = {
      ...this.state,
      spec: next,
      dirty: true,
      saveStatus: "dirty",
      ...(options.selection ? { selection: options.selection } : {})
    };
    this.emit("spec");
    return true;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): void {
    if (this.state.readOnly) return;
    const step = this.past.pop();
    if (!step) return;
    const current = this.state.spec;
    const next = replay(step.after, step.before, current);
    this.future.push({ mark: this.nextMark++, before: next, after: current });
    this.travel(next);
  }

  redo(): void {
    if (this.state.readOnly) return;
    const step = this.future.pop();
    if (!step) return;
    const current = this.state.spec;
    const next = replay(step.before, step.after, current);
    this.past.push({ mark: this.nextMark++, before: current, after: next });
    this.travel(next);
  }

  private travel(spec: WhiteboardSpec): void {
    this.coalesce = undefined;
    this.state = { ...this.state, spec, dirty: true, saveStatus: "dirty", editingId: undefined };
    this.state = { ...this.state, selection: this.existing(this.state.selection) };
    this.emit("spec");
  }

  /**
   * A newer board arrived from the host (merged or taken as-is). History
   * stays: undo and redo replay onto it (see `replay`), never back past it.
   */
  replaceSpec(spec: WhiteboardSpec, patch: Partial<EditorState> = {}): void {
    this.coalesce = undefined;
    this.state = { ...this.state, ...patch, spec };
    this.state = { ...this.state, selection: this.existing(this.state.selection) };
    this.emit("spec");
  }

  /** Ids in `ids` that still exist (elements, frames, connectors). */
  existing(ids: string[]): string[] {
    const known = new Set<string>();
    for (const frame of this.state.spec.frames) known.add(frame.id);
    for (const { element } of ownedElements(this.state.spec)) known.add(element.id);
    for (const connector of this.state.spec.connectors ?? []) known.add(connector.id);
    return ids.filter((id) => known.has(id));
  }

  toast(text: string): void {
    this.set({ toast: { text, at: Date.now() } });
  }
}

const GRID_KEY = "mokun-whiteboard-grid-snap";

/** The viewer's grid choice survives reloads; storage may be unavailable (private windows, file://). */
function readGridPreference(): boolean {
  try {
    return globalThis.localStorage?.getItem(GRID_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remember the grid choice; false when storage is blocked (it then lasts this session only). */
export function writeGridPreference(on: boolean): boolean {
  try {
    globalThis.localStorage?.setItem(GRID_KEY, on ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}

export function initialState(
  spec: WhiteboardSpec,
  options: { revision?: string | undefined; readOnly?: boolean }
): EditorState {
  return {
    spec,
    base: spec,
    baseRevision: options.revision,
    selection: [],
    tool: "select",
    shape: "roundRect",
    stickyColor: "#fef3bd",
    penColor: "#e0501a",
    penMode: "pen",
    gridSnap: readGridPreference(),
    emoji: "👍",
    camera: { x: 80, y: 80, zoom: 1 },
    dirty: false,
    saveStatus: "saved",
    saveMessage: undefined,
    conflicts: [],
    activeCommentId: undefined,
    panels: { comments: false, frames: false, minimap: false },
    presenting: undefined,
    voting: false,
    timer: undefined,
    editingId: undefined,
    readOnly: options.readOnly === true,
    toast: undefined
  };
}
