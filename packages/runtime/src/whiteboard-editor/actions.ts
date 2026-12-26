/**
 * Every user-facing command in one place — keyboard shortcuts, the context
 * menu, the toolbars, and the selection bar all call these, so a command
 * behaves the same from every surface.
 */

import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import type {
  WhiteboardCommentAnchor,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate, moveItems, reorderItems } from "./commands.js";
import {
  formatItems,
  holdsText,
  setList,
  toggleMark,
  type FormatPatch
} from "./commands-format.js";
import {
  addComment,
  applyTemplate,
  clearVotes,
  frameAround,
  commentMessage,
  markSent,
  sendableComments,
  vote
} from "./commands-board.js";
import { BoardActions } from "./actions-board.js";
import { selectionUnits, unlockedIds } from "./commands-arrange.js";
import { mindParent, relayoutMindMaps } from "./commands-blocks.js";
import { duplicateWithConnectors } from "./commands-connectors.js";
import type { EditorContext } from "./context.js";
import type { WhiteboardHost } from "./host.js";
import type { OpenOptions } from "./text-edit-target.js";
import { selectionRect, unionRect } from "./hit-test.js";
import {
  writeGridPreference,
  type CommitOptions,
  type Panels,
  type ShapeKind,
  type Tool
} from "./state.js";

export interface ActionHooks {
  editText(id: string, options?: OpenOptions): void;
  commitEditing(): void;
  exportAs(format: "png" | "png-frame" | "pdf" | "html" | "json"): Promise<void>;
  importFile(file: File): Promise<void>;
  copy(): void;
  cut(): void;
  pasteFromMemory(): void;
  saveNow(): Promise<void>;
  openSearch(): void;
  /** ⌘K: the link editor for the selection (or the words being typed). */
  openLink(): void;
  /**
   * Link the words selected in the text being edited (undefined unlinks,
   * null only returns the caret); false when nothing is being edited.
   */
  linkEditing(href: string | undefined | null): boolean;
  /** Mark the words selected in the text being edited; false when nothing is being edited. */
  markEditing(mark: "bold" | "italic" | "underline" | "strike"): boolean;
}

export class Actions {
  hooks!: ActionHooks;
  readonly board: BoardActions;
  /** The comment just added and its undo step, until its card picks it up. */
  private freshComment: { id: string; step: number | undefined } | undefined;

  constructor(private readonly context: EditorContext) {
    this.board = new BoardActions(context, {
      commit: (spec, options) => this.commit(spec, options),
      editText: (id, options) => this.hooks.editText(id, options)
    });
  }

  /** Where the editor runs (open links, save, export). */
  get host(): WhiteboardHost {
    return this.context.host;
  }

  private get store() {
    return this.context.store;
  }

  private get spec(): WhiteboardSpec {
    return this.store.state.spec;
  }

  /** False when `spec` changes nothing (no undo step, no save). */
  commit(spec: WhiteboardSpec, options: CommitOptions = {}): boolean {
    return this.store.commit(spec, options);
  }

  // MARK: tools + selection

  setTool(tool: Tool, shape?: ShapeKind): void {
    this.hooks.commitEditing();
    this.store.set(
      { tool, ...(shape ? { shape } : {}), ...(tool === "select" ? {} : { selection: [] }) },
      "selection"
    );
  }

  /** Select ids — a grouped item brings its whole group (Miro). */
  select(ids: string[]): void {
    this.store.set(
      { selection: selectionUnits(this.spec, ids), activeCommentId: undefined },
      "selection"
    );
  }

  selectAll(): void {
    this.select([
      ...ownedElements(this.spec, { visibleOnly: true }).map(({ element }) => element.id),
      ...(this.spec.connectors ?? []).map((connector) => connector.id)
    ]);
  }

  /** Unwinds one layer; false when there was none (the host may then take the key). */
  escape(): boolean {
    const state = this.store.state;
    if (state.editingId) this.hooks.commitEditing();
    else if (state.activeCommentId) this.store.set({ activeCommentId: undefined }, "selection");
    else if (state.selection.length > 0) this.select([]);
    else if (state.tool !== "select") this.setTool("select");
    else return false;
    return true;
  }

  // MARK: edit

  /** Delete the selection (a mind node takes its branch; locked items stay). */
  deleteSelection(): void {
    const ids = this.store.state.selection;
    if (ids.length === 0 || this.store.state.readOnly) return;
    const doomed = unlockedIds(this.spec, selectionUnits(this.spec, ids, { branches: true }));
    if (doomed.length === 0) return;
    // A deleted mind node closes its gap, and its parent takes the selection (keep typing branches).
    const next = relayoutMindMaps(this.spec, deleteItems(this.spec, doomed), doomed);
    const parent = ids.length === 1 ? mindParent(this.spec, ids[0]!) : undefined;
    this.commit(next, { selection: parent && locate(next, parent) ? [parent] : [] });
  }

  /** Miro's "Create frame" around the selected items. */
  frameSelection(): void {
    const ids = this.store.state.selection;
    if (ids.length === 0 || this.store.state.readOnly) return;
    const result = frameAround(this.spec, ids);
    if (result.id) this.commit(result.spec, { selection: [result.id] });
  }

  duplicateSelection(): void {
    const ids = this.store.state.selection;
    if (ids.length === 0) return;
    const result = duplicateWithConnectors(this.spec, ids);
    this.commit(result.spec, { selection: result.ids });
  }

  reorder(toFront: boolean): void {
    const ids = this.store.state.selection;
    if (ids.length > 0) this.commit(reorderItems(this.spec, ids, toFront));
  }

  format(patch: FormatPatch, coalesceKey?: string): void {
    const ids = this.store.state.selection;
    if (ids.length > 0)
      this.commit(formatItems(this.spec, ids, patch), coalesceKey ? { coalesceKey } : {});
  }

  toggleMark(mark: "bold" | "italic" | "underline" | "strike"): void {
    // While typing, the mark goes on the selected words (partial formatting).
    if (this.hooks.markEditing(mark)) return;
    this.commit(toggleMark(this.spec, this.store.state.selection, mark));
  }

  setList(list: "bullet" | "number"): void {
    this.commit(setList(this.spec, this.store.state.selection, list));
  }

  editSelection(): void {
    const id = this.store.state.selection[0];
    if (!id) return;
    const found = locate(this.spec, id);
    const editable =
      holdsText(found?.element) ||
      this.spec.frames.some((frame) => frame.id === id) ||
      (this.spec.connectors ?? []).some((connector) => connector.id === id);
    if (editable) this.hooks.editText(id, { selectAll: false });
  }

  nudge(dx: number, dy: number): void {
    const ids = selectionUnits(this.spec, this.store.state.selection, { branches: true });
    if (ids.length === 0) return;
    this.commit(moveItems(this.spec, ids, dx, dy), { coalesceKey: "nudge" });
  }

  undo(): void {
    this.hooks.commitEditing();
    this.store.undo();
  }

  redo(): void {
    this.hooks.commitEditing();
    this.store.redo();
  }

  /** Snap to grid on / off (⌘'). */
  toggleGrid(): void {
    const on = !this.store.state.gridSnap;
    writeGridPreference(on);
    this.store.set({ gridSnap: on });
    this.store.toast(on ? "Snap to grid on" : "Snap to grid off");
  }

  // MARK: camera

  zoomBy(factor: number): void {
    this.context.zoomCenter(this.store.state.camera.zoom * factor);
  }

  zoomTo(zoom: number): void {
    this.context.zoomCenter(zoom);
  }

  zoomToFit(): void {
    this.context.fit(boardBounds(this.spec));
  }

  zoomToSelection(): void {
    const rects = this.store.state.selection
      .map((id) => selectionRect(this.spec, id))
      .filter((rect) => rect !== undefined);
    this.context.fit(unionRect(rects) ?? boardBounds(this.spec), 2);
  }

  focusFrame(id: string): void {
    const frame = this.spec.frames.find((item) => item.id === id);
    if (!frame) return;
    this.select([id]);
    this.context.fit({ ...frame.box, y: frame.box.y - 28, height: frame.box.height + 28 });
  }

  // MARK: comments

  addCommentAt(anchor: WhiteboardCommentAnchor): void {
    const result = addComment(this.spec, anchor);
    this.commit(result.spec);
    this.freshComment = { id: result.id, step: this.store.historyMark() };
    this.store.set({ activeCommentId: result.id, tool: "select", selection: [] }, "selection");
  }

  /**
   * The undo step that added comment `id`, when it was just added (read once,
   * by its card): closing it empty joins that step, so no trace is left.
   */
  takeFreshComment(id: string): number | undefined {
    const fresh = this.freshComment;
    this.freshComment = undefined;
    return fresh?.id === id ? fresh.step : undefined;
  }

  commentOnSelection(): void {
    const id = this.store.state.selection[0];
    if (!id) return;
    const isFrame = this.spec.frames.some((frame) => frame.id === id);
    this.addCommentAt(isFrame ? { frameId: id, fx: 1, fy: 0 } : { elementId: id, fx: 1, fy: 0 });
  }

  async sendComments(): Promise<void> {
    const host = this.context.host;
    const message = commentMessage(this.spec);
    if (!message || !host.sendToChat) return;
    const ids = sendableComments(this.spec).map((comment) => comment.id);
    const ok = await host.sendToChat(message);
    if (ok) {
      this.commit(markSent(this.spec, ids));
      this.store.toast(
        ids.length === 1 ? "Sent 1 comment to Mokun" : `Sent ${ids.length} comments to Mokun`
      );
    } else {
      this.store.toast("Could not send the comments");
    }
  }

  // MARK: workshop

  togglePanel(panel: keyof Panels): void {
    const panels = this.store.state.panels;
    this.store.set({ panels: { ...panels, [panel]: !panels[panel] } });
  }

  toggleVoting(): void {
    this.store.set(
      { voting: !this.store.state.voting, tool: "select", selection: [] },
      "selection"
    );
  }

  castVote(id: string, delta: 1 | -1): void {
    this.commit(vote(this.spec, id, delta));
  }

  clearVotes(): void {
    this.commit(clearVotes(this.spec));
  }

  startTimer(minutes: number): void {
    this.store.set({ timer: { endsAt: Date.now() + minutes * 60_000, total: minutes * 60_000 } });
  }

  stopTimer(): void {
    this.store.set({ timer: undefined });
  }

  present(index = 0): void {
    const frames = this.spec.frames.filter((frame) => !frame.hidden);
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, index));
    this.hooks.commitEditing();
    this.store.set({ presenting: clamped, selection: [], activeCommentId: undefined });
    const frame = frames[clamped]!;
    this.context.fit({ ...frame.box, y: frame.box.y - 12, height: frame.box.height + 24 }, 3);
  }

  stopPresenting(): void {
    this.store.set({ presenting: undefined });
  }

  applyTemplate(id: string): void {
    this.commit(applyTemplate(this.spec, id));
    requestAnimationFrame(() => this.zoomToFit());
  }
}
