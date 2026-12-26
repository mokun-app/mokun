/**
 * In-place text editing, Miro-style. Text, stickies, and shapes edit as rich
 * text (select a word, ⌘B — partial marks, see rich-text.ts) in a borderless
 * field laid exactly over the rendered text (text-field-look.ts), turned
 * with its item; stickies and shapes auto-fit as you type. Table cells
 * (⇥ / ⇧⇥ walk the cells), card titles, frame names, and connector labels
 * edit as plain text. Mind-map nodes: ⇥ adds a child, ↵ a sibling. Commit on
 * blur / Escape / ⌘↵; an empty new text element is removed again.
 */

import { connectorLabelPoint, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import { targetBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { contentText } from "../whiteboard/whiteboard-shorthand.js";
import type { WhiteboardSpec, WhiteboardText } from "../whiteboard/whiteboard-spec-types.js";
import { locate } from "./commands.js";
import { holdsText } from "./commands-format.js";
import type { EditorContext } from "./context.js";
import type { BoardView } from "./board-view.js";
import { selectedRangeIn, selectRange } from "./field-selection.js";
import type { Point } from "./hit-test.js";
import { htmlToRich } from "./rich-text.js";
import { committedText, isMindShape } from "./text-edit-commit.js";
import {
  editedText,
  storedSize,
  textTargetFor,
  type OpenOptions,
  type TextTarget
} from "./text-edit-target.js";
import { placeCaret, plainTextField, richTextField } from "./text-field.js";
import { fitFontSize } from "./text-fit.js";
import { targetLook, type FieldLook } from "./text-field-look.js";

interface Session {
  target: TextTarget;
  field: HTMLTextAreaElement | HTMLDivElement;
  isNew: boolean;
  /** The undo step that created a new item: abandoning it (left empty) joins that step. */
  createdStep: number | undefined;
  original: string | WhiteboardText;
  /** Font size the text may grow back to (the stored size at open, or the last one picked). */
  baseSize: number;
  /** Stored size last seen — a size picked in the format bar resets `baseSize`. */
  storedSize: number;
  /** Auto-fitted size (board px) for stickies and shapes. */
  fitSize: number | undefined;
}

type Mark = "bold" | "italic" | "underline" | "strike";
const COMMANDS: Record<Mark, string> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strikeThrough"
};
const MARK_KEYS: Record<string, Mark> = { b: "bold", i: "italic", u: "underline" };

export interface TextEditorHooks {
  /** A mind-map key while typing in a node: the editor commits, then the board adds the node. */
  mindKey(id: string, key: "child" | "sibling"): void;
  /** ⌘K while typing: open the link editor (it keeps this field's selection). */
  linkKey(): void;
}

export class TextEditor {
  private session: Session | undefined;
  /** The field's last selection: once focus visits the link editor, WebKit no longer has it. */
  private savedRange: Range | undefined;
  private readonly keepSelection = (): void => {
    this.savedRange = (this.session && selectedRangeIn(this.session.field)) ?? this.savedRange;
  };

  constructor(
    private readonly context: EditorContext,
    private readonly board: BoardView,
    private readonly hooks: TextEditorHooks
  ) {
    // Pressing the format bar (or its menus) keeps the caret in the field: no blur, no commit.
    context.layers.root.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.session) return;
        const path = event.composedPath();
        if (path[0] === this.session.field || path.includes(this.session.field)) return;
        if (path[0] instanceof HTMLTextAreaElement || path[0] instanceof HTMLInputElement) return;
        if (
          path.some((node) => node instanceof HTMLElement && node.classList.contains("wb-surface"))
        )
          event.preventDefault();
      },
      true
    );
  }

  get active(): boolean {
    return this.session !== undefined;
  }

  /** Id being edited and whether it is rich text (the format bar asks). */
  get editing(): { id: string; rich: boolean } | undefined {
    return this.session
      ? { id: this.session.target.id, rich: this.session.target.kind === "rich" }
      : undefined;
  }

  open(id: string, options: OpenOptions = {}): void {
    if (this.context.store.state.readOnly) return;
    // A new item was committed just before it opens — before the previous field commits.
    const createdStep = options.isNew === true ? this.context.store.historyMark() : undefined;
    this.commit();
    const spec = this.context.store.state.spec;
    const target = textTargetFor(this.context.store, spec, id, options);
    if (!target) return;
    const { original, size } = editedText(spec, id, target);
    const field =
      target.kind === "rich"
        ? richTextField(original)
        : plainTextField(contentText(original), target);
    this.session = {
      target,
      field,
      isNew: options.isNew === true,
      createdStep,
      original,
      baseSize: size,
      storedSize: size,
      fitSize: undefined
    };
    field.addEventListener("keydown", (event) => this.keydown(event as KeyboardEvent));
    field.addEventListener("input", () => {
      if (field instanceof HTMLDivElement) field.classList.toggle("is-empty", !field.textContent);
      this.position();
    });
    field.addEventListener("blur", (event) => {
      // Focus moving into the link editor keeps the session (and the selected words).
      const next = (event as FocusEvent).relatedTarget;
      if (!(next instanceof Element && next.closest("[data-keeps-editing]"))) this.commit();
    });
    document.addEventListener("selectionchange", this.keepSelection);
    this.context.layers.chrome.append(field);
    this.position();
    this.context.store.set({ editingId: id, selection: [id] }, "selection");
    if (target.kind === "rich") this.board.setHidden(id, true);
    // Focus now so keys typed right after the double-click land in the field.
    field.focus({ preventScroll: true });
    placeCaret(field, options.selectAll === true);
    requestAnimationFrame(() => {
      if (this.session?.field === field && this.context.layers.shadow.activeElement !== field)
        field.focus({ preventScroll: true });
    });
  }

  /**
   * Link the selected words (or the whole text) — undefined unlinks, null
   * only returns the caret. False when no rich text is being edited.
   */
  applyLink(href: string | undefined | null): boolean {
    const field = this.session?.field;
    if (!(field instanceof HTMLDivElement)) return false;
    field.focus({ preventScroll: true });
    if (this.savedRange) selectRange(this.savedRange);
    this.savedRange = undefined;
    if (href === null) return true;
    const collapsed = selectedRangeIn(field)?.collapsed ?? true;
    if (collapsed) document.execCommand("selectAll");
    if (href) document.execCommand("createLink", false, href);
    else document.execCommand("unlink");
    if (collapsed) window.getSelection()?.collapseToEnd();
    this.position();
    return true;
  }

  /** Bold / italic / … on the selected words (or the whole text when nothing is selected). */
  applyMark(mark: Mark): boolean {
    const field = this.session?.field;
    if (!(field instanceof HTMLDivElement)) return false;
    field.focus({ preventScroll: true });
    const collapsed = selectedRangeIn(field)?.collapsed ?? true;
    if (collapsed) document.execCommand("selectAll");
    document.execCommand(COMMANDS[mark]);
    if (collapsed) window.getSelection()?.collapseToEnd();
    this.position();
    return true;
  }

  private keydown(event: KeyboardEvent): void {
    event.stopPropagation();
    const session = this.session;
    if (event.isComposing || !session) return;
    const { target } = session;
    const command = event.metaKey || event.ctrlKey;
    const pill = target.kind === "frame" || target.kind === "label";
    if (event.key === "Escape" || (event.key === "Enter" && (command || pill))) {
      event.preventDefault();
      this.commit();
      return;
    }
    if (command && target.kind === "rich" && event.key.toLowerCase() === "k") {
      event.preventDefault();
      this.keepSelection();
      this.hooks.linkKey();
      return;
    }
    const mark = command && target.kind === "rich" ? MARK_KEYS[event.key.toLowerCase()] : undefined;
    if (mark) {
      event.preventDefault();
      this.applyMark(mark);
      return;
    }
    if (target.kind === "cell" && event.key === "Tab") {
      event.preventDefault();
      this.commit();
      this.openNextCell(target, event.shiftKey ? -1 : 1);
      return;
    }
    const element =
      target.kind === "rich"
        ? locate(this.context.store.state.spec, target.id)?.element
        : undefined;
    const mind = element?.kind === "shape" && element.mind === true;
    if (mind && (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey))) {
      event.preventDefault();
      this.commit();
      this.hooks.mindKey(target.id, event.key === "Tab" ? "child" : "sibling");
    }
  }

  private openNextCell(target: Extract<TextTarget, { kind: "cell" }>, step: 1 | -1): void {
    const table = locate(this.context.store.state.spec, target.id)?.element;
    if (table?.kind !== "table") return;
    const cols = table.rows[0]?.length ?? 1;
    const index = target.row * cols + target.col + step;
    if (index < 0 || index >= table.rows.length * cols) return;
    this.open(target.id, {
      cell: { row: Math.floor(index / cols), col: index % cols },
      selectAll: true
    });
  }

  /** Keep the field on its text through camera moves, typing, and format changes. */
  position(): void {
    const session = this.session;
    if (!session) return;
    const state = this.context.store.state;
    const spec = state.spec;
    const { target, field } = session;
    const style = field.style;
    if (target.kind === "frame" || target.kind === "label") {
      const at = this.pillPoint(spec, target);
      if (!at) return;
      Object.assign(style, {
        left: `${at.x}px`,
        top: `${at.y}px`,
        width: "180px",
        height: "26px",
        fontSize: "13px",
        fontWeight: "600",
        textAlign: target.kind === "label" ? "center" : "left"
      });
      return;
    }
    const look = targetLook(spec, target);
    if (!look) return;
    this.layout(session, look);
  }

  private pillPoint(
    spec: WhiteboardSpec,
    target: Extract<TextTarget, { kind: "frame" | "label" }>
  ): Point | undefined {
    if (target.kind === "frame") {
      const rect = targetBoardRect(spec, target.id);
      return rect ? this.context.toScreen({ x: rect.x + 12, y: rect.y - 26 }) : undefined;
    }
    const connector = (spec.connectors ?? []).find((item) => item.id === target.id);
    const layout = connector ? connectorLayout(spec, connector) : undefined;
    if (!layout) return undefined;
    const at = this.context.toScreen(connectorLabelPoint(layout, target.at));
    return { x: at.x - 90, y: at.y - 13 };
  }

  private layout(session: Session, look: FieldLook): void {
    const state = this.context.store.state;
    const zoom = state.camera.zoom;
    const field = session.field;
    const style = field.style;
    const element = locate(state.spec, session.target.id)?.element;
    if (holdsText(element) && session.target.kind === "rich") {
      const stored = storedSize(element);
      if (stored !== session.storedSize) {
        // A size picked in the format bar while typing becomes the new ceiling.
        session.storedSize = stored;
        session.baseSize = stored;
      }
    }
    const screen = this.context.screenRect(look.area);
    Object.assign(style, {
      left: `${screen.x}px`,
      width: `${Math.max(4, screen.width)}px`,
      fontFamily: look.family,
      lineHeight: String(look.lineHeight),
      letterSpacing: `${look.tracking}em`,
      textAlign: look.align,
      color: look.color,
      fontWeight: look.weight ?? ""
    });
    const contentHeight = (size: number): number => {
      style.fontSize = `${size * zoom}px`;
      style.height = "0px";
      return field.scrollHeight;
    };
    let top = screen.y;
    let height: number;
    if (!look.fixed) {
      height = Math.max(
        Math.min(screen.height, session.baseSize * look.lineHeight * zoom),
        contentHeight(session.baseSize)
      );
    } else if (isMindShape(element)) {
      // Mind nodes widen to their text on commit: keep the size, let the field grow.
      height = Math.max(screen.height, contentHeight(session.baseSize));
      top = screen.y + (screen.height - height) / 2;
    } else {
      // Paper and shapes: shrink to fit the box (grow back when text is removed), centered like the render.
      session.fitSize = fitFontSize(
        session.baseSize,
        (size) => contentHeight(size) <= screen.height + 1
      );
      height = Math.min(screen.height, contentHeight(session.fitSize));
      top = screen.y + (screen.height - height) / 2;
    }
    style.top = `${top}px`;
    style.height = `${height}px`;
    // Turned items: the field turns around the item's center.
    if (look.rotation) {
      const pivot = this.context.toScreen(look.pivot);
      style.transformOrigin = `${pivot.x - screen.x}px ${pivot.y - top}px`;
      style.transform = `rotate(${look.rotation}deg)`;
    } else {
      style.transform = "";
    }
  }

  commit(): void {
    const session = this.session;
    if (!session) return;
    this.session = undefined;
    this.savedRange = undefined;
    document.removeEventListener("selectionchange", this.keepSelection);
    const { target, field, isNew, createdStep, original, fitSize } = session;
    const hadFocus = this.context.layers.shadow.activeElement === field;
    // Measure before the field leaves the DOM (a detached field measures 0).
    const typedHeight = field.scrollHeight / this.context.store.state.camera.zoom;
    const rich = field instanceof HTMLDivElement ? htmlToRich(field) : undefined;
    const value = field instanceof HTMLTextAreaElement ? field.value : "";
    field.remove();
    // Keys go back to the board (shortcuts) instead of the page body.
    if (hadFocus) this.context.layers.root.focus({ preventScroll: true });
    this.board.setHidden(target.id, false);
    const store = this.context.store;
    const spec = store.state.spec;
    const { next, abandoned } = committedText(spec, {
      target,
      isNew,
      original,
      fitSize,
      typedHeight,
      value,
      rich
    });
    store.set({ editingId: undefined }, "ui");
    const exists =
      locate(next, target.id) !== undefined ||
      next.frames.some((frame) => frame.id === target.id) ||
      (next.connectors ?? []).some((connector) => connector.id === target.id);
    const committed = store.commit(next, {
      selection: exists ? [target.id] : [],
      // An abandoned new text leaves history as if it was never made.
      joinSince: abandoned ? createdStep : undefined
    });
    // Nothing changed: still re-render, the item was hidden under the field.
    if (!committed) store.set({}, "spec");
  }
}
