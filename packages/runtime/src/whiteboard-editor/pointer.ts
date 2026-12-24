/**
 * Pointer gestures. Previews move DOM nodes and the overlay; the spec changes
 * once, on release. Rules (Miro conventions): dragging an element moves it (a group
 * or mind-map branch moves as one, locked items stay; ⌥ drags a copy, ⌘
 * skips snapping, Shift locks the axis); dragging empty space or a frame's
 * body draws a marquee; a frame moves by its name chip or once selected.
 * Resize, scale, rotate, pen / eraser, and path editing are Gesture objects
 * (gesture-*.ts); the drags live in pointer-drag.ts, what a press starts in
 * pointer-start.ts, connector drawing in pointer-link.ts, touch pinch in
 * pointer-touch.ts.
 */

import type { ConnectorSide } from "../whiteboard/whiteboard-connector-route.js";
import type { Actions } from "./actions.js";
import type { BoardView } from "./board-view.js";
import type { EditorContext } from "./context.js";
import type { Gesture, GestureEnv } from "./gesture.js";
import { BendGesture } from "./gesture-connector.js";
import { hitTest, type Point } from "./hit-test.js";
import type { HandleName, OverlayView } from "./overlay.js";
import { previewDrag, releaseDrag, type Drag } from "./pointer-drag.js";
import { doubleClickAt, removeBend, resizeGesture, rotateGesture } from "./pointer-handles.js";
import { linkTarget, quickPreview } from "./pointer-link.js";
import { openLinkAt, startTool } from "./pointer-start.js";
import { TouchGestures } from "./pointer-touch.js";
import type { TextEditor } from "./text-editor.js";

export class PointerController {
  private drag: Drag | undefined;
  private gesture: Gesture | undefined;
  private frame = 0;
  private lastEvent: PointerEvent | undefined;
  private hoverFrame = 0;
  private hoverEvent: PointerEvent | undefined;
  private readonly env: GestureEnv;
  spaceHeld = false;
  lastBoardPoint: Point | undefined;

  constructor(
    private readonly context: EditorContext,
    private readonly board: BoardView,
    private readonly overlay: OverlayView,
    private readonly actions: Actions,
    private readonly text: TextEditor,
    signal: AbortSignal
  ) {
    this.env = { context, board, overlay, actions };
    const viewport = context.layers.viewport;
    const touch = new TouchGestures(context, () => this.cancel());
    viewport.addEventListener("pointerdown", (event) => {
      if (!touch.down(event)) this.down(event);
    });
    // Links in board text never navigate the editor itself.
    viewport.addEventListener("click", (event) => {
      if (event.composedPath().some((node) => node instanceof HTMLAnchorElement))
        event.preventDefault();
    });
    viewport.addEventListener("dblclick", (event) =>
      doubleClickAt(this.env, this.text, context.boardPoint(event.clientX, event.clientY))
    );
    viewport.addEventListener("wheel", (event) => context.wheel(event), { passive: false });
    window.addEventListener(
      "pointermove",
      (event) => {
        if (!touch.move(event)) this.move(event);
      },
      { signal }
    );
    window.addEventListener(
      "pointerup",
      (event) => {
        if (!touch.up(event)) this.up(event);
      },
      { signal }
    );
    window.addEventListener(
      "pointercancel",
      (event) => {
        touch.up(event);
        this.cancel();
      },
      { signal }
    );
    // Space released while the window was away never reaches the board.
    window.addEventListener(
      "blur",
      () => {
        if (!this.spaceHeld) return;
        this.spaceHeld = false;
        this.syncCursor();
      },
      { signal }
    );
  }

  /** A drag or gesture is under way (Esc cancels it instead of clearing the selection). */
  get busy(): boolean {
    return this.drag !== undefined || this.gesture !== undefined;
  }

  private get store() {
    return this.context.store;
  }

  private begin(gesture: Gesture, event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.drag = undefined;
    this.gesture = gesture;
  }

  private down(event: PointerEvent): void {
    this.context.layers.root.focus({ preventScroll: true });
    if (openLinkAt(this.env, event)) return;
    if (event.button === 2 || (event.button === 0 && event.ctrlKey)) return; // context menu
    if (event.button !== 0 && event.button !== 1) return;
    this.context.stopCamera();
    if (this.text.active) this.text.commit();
    const state = this.store.state;
    if (state.activeCommentId) this.store.set({ activeCommentId: undefined }, "selection");
    const point = this.context.boardPoint(event.clientX, event.clientY);
    this.lastBoardPoint = point;
    event.preventDefault();
    this.context.layers.viewport.setPointerCapture?.(event.pointerId);

    if (
      event.button === 1 ||
      this.spaceHeld ||
      state.tool === "pan" ||
      state.presenting !== undefined
    ) {
      this.drag = { kind: "pan", lastX: event.clientX, lastY: event.clientY };
      this.syncCursor();
      return;
    }
    if (state.readOnly) return;
    const hit = hitTest(state.spec, point, state.camera.zoom);

    if (state.voting) {
      if (hit?.kind === "element") this.actions.castVote(hit.id, event.altKey ? -1 : 1);
      return;
    }
    const started = startTool(this.env, event, point, hit);
    if (started.drag) this.drag = started.drag;
    if (started.gesture) this.gesture = started.gesture;
  }

  private move(event: PointerEvent): void {
    if (!this.drag && !this.gesture) {
      this.hoverEvent = event;
      if (!this.hoverFrame) {
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0;
          if (this.hoverEvent && !this.drag && !this.gesture) this.hover(this.hoverEvent);
        });
      }
      return;
    }
    this.lastEvent = event;
    if (!this.frame) this.frame = requestAnimationFrame(() => this.flush());
  }

  private hover(event: PointerEvent): void {
    const state = this.store.state;
    const linking = state.tool === "connector";
    if ((state.tool !== "select" && !linking) || state.readOnly || event.buttons !== 0) return;
    const inside =
      this.context.layers.viewport.contains(event.target as Node) ||
      event.composedPath().includes(this.context.layers.viewport);
    const point = this.context.boardPoint(event.clientX, event.clientY);
    const hoverId = !inside
      ? undefined
      : linking
        ? linkTarget(state.spec, point, state.camera.zoom)?.id
        : ((hit) => (hit?.kind === "element" || hit?.kind === "connector" ? hit.id : undefined))(
            hitTest(state.spec, point, state.camera.zoom)
          );
    if (hoverId !== this.overlay.transient.hoverId) {
      if (hoverId) this.overlay.transient.hoverId = hoverId;
      else delete this.overlay.transient.hoverId;
      this.overlay.draw();
    }
  }

  private flush(): void {
    this.frame = 0;
    const event = this.lastEvent;
    if (!event) return;
    const point = this.context.boardPoint(event.clientX, event.clientY);
    this.lastBoardPoint = point;
    if (this.gesture) {
      this.gesture.update(point, event);
      this.overlay.draw();
      return;
    }
    if (this.drag && previewDrag(this.env, this.drag, point, event)) this.overlay.draw();
  }

  private up(event: PointerEvent): void {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.lastEvent = event;
      this.flush();
    }
    const point = this.context.boardPoint(event.clientX, event.clientY);
    const gesture = this.gesture;
    if (gesture) {
      this.gesture = undefined;
      this.resetTransient();
      this.board.clearTransforms();
      gesture.finish(point, event);
      this.overlay.draw();
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    this.resetTransient();
    this.board.clearTransforms();
    if (drag.kind === "pan") this.syncCursor();
    else releaseDrag(this.env, this.text, drag, point);
    this.overlay.draw();
  }

  private resetTransient(): void {
    const { hoverId, search } = this.overlay.transient;
    this.overlay.transient = { ...(hoverId ? { hoverId } : {}), ...(search ? { search } : {}) };
  }

  /** Esc, pointercancel, or a second finger (pinch takes over). */
  cancel(): void {
    const drag = this.drag;
    this.drag = undefined;
    this.gesture?.cancel();
    this.gesture = undefined;
    this.overlay.transient = {};
    this.board.clearTransforms();
    if (drag?.kind === "rewire") this.board.setConnectorHidden(drag.id, false);
    if (drag?.kind === "move") this.board.render(this.store.state.spec);
    this.overlay.draw();
  }

  /** A resize handle: one item resizes (in its own turned frame); a multi-selection scales as one. */
  startResize(handle: HandleName, event: PointerEvent): void {
    const gesture = resizeGesture(
      this.env,
      handle,
      this.context.boardPoint(event.clientX, event.clientY)
    );
    if (gesture) this.begin(gesture, event);
  }

  startRotate(event: PointerEvent): void {
    const gesture = rotateGesture(this.env, this.context.boardPoint(event.clientX, event.clientY));
    if (gesture) this.begin(gesture, event);
  }

  /** A bend handle (move it) or a midpoint dot (a new bend there). */
  startBend(index: number, insert: boolean, event: PointerEvent): void {
    const id = this.store.state.selection[0];
    if (!id || this.store.state.readOnly) return;
    this.begin(
      new BendGesture(
        this.env,
        id,
        index,
        insert,
        this.context.boardPoint(event.clientX, event.clientY)
      ),
      event
    );
  }

  removeBend(index: number): void {
    removeBend(this.env, index);
  }

  /** Hovering a side dot previews what a click makes (Miro): the neighbor link, or a ghost copy. */
  previewQuick(side: ConnectorSide | undefined): void {
    const t = this.overlay.transient;
    if (t.quick?.side === side) return;
    const id = this.store.state.selection[0];
    const quick =
      side && id && !this.drag && !this.gesture
        ? quickPreview(this.store.state.spec, id, side)
        : undefined;
    if (quick) t.quick = quick;
    else delete t.quick;
    this.overlay.draw();
  }

  /** Pointer down on a side dot of the selected item. */
  startLink(side: ConnectorSide, event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    delete this.overlay.transient.quick;
    const id = this.store.state.selection[0];
    if (!id || this.store.state.readOnly) return;
    const start = this.context.boardPoint(event.clientX, event.clientY);
    this.drag = {
      kind: "link",
      from: id,
      fromSide: side,
      viaDot: true,
      start,
      moved: false,
      target: undefined,
      end: start
    };
  }

  /** Pointer down on an end handle of the selected connector. */
  startRewire(end: "from" | "to", event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const id = this.store.state.selection[0];
    if (!id || this.store.state.readOnly) return;
    const start = this.context.boardPoint(event.clientX, event.clientY);
    this.drag = { kind: "rewire", id, end, start, moved: false, target: undefined, point: start };
  }

  syncCursor(): void {
    const state = this.store.state;
    const cursors: Record<string, string> = {
      select: "default",
      pan: "grab",
      text: "text",
      sticky: "copy",
      shape: "crosshair",
      draw: "crosshair",
      frame: "crosshair",
      connector: "crosshair",
      comment: "crosshair",
      mindmap: "copy",
      table: "crosshair",
      card: "copy",
      emoji: "copy"
    };
    const panning = this.drag?.kind === "pan";
    this.context.layers.viewport.style.cursor = panning
      ? "grabbing"
      : this.spaceHeld || state.presenting !== undefined
        ? "grab"
        : state.voting
          ? "pointer"
          : state.tool === "draw" && state.penMode === "eraser"
            ? "cell"
            : (cursors[state.tool] ?? "default");
  }
}
