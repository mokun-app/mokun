/**
 * In-place text editing, Miro-style. Text, stickies, and shapes edit as rich
 * text (select a word, ⌘B — partial marks, see rich-text.ts) in a borderless
 * field laid exactly over the rendered text (text-field-look.ts), turned
 * with its item; stickies and shapes auto-fit as you type. Table cells
 * (⇥ / ⇧⇥ walk the cells), card titles, frame names, and connector labels
 * edit as plain text. Mind-map nodes: ⇥ adds a child, ↵ a sibling. Commit on
 * blur / Escape / ⌘↵; an empty new text element is removed again.
 */

import {
  connectorFractionAt,
  connectorLabelPoint,
  connectorLayout
} from "../tools/whiteboard-connector-route.js";
import { targetBoardRect } from "../tools/whiteboard-geometry.js";
import { contentText } from "../tools/whiteboard-shorthand.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardElement,
  type WhiteboardSpec,
  type WhiteboardText
} from "../tools/whiteboard-spec-types.js";
import { deleteItems, locate, resizeItem } from "./commands.js";
import { patchFrame } from "./commands-board.js";
import { cellRect, fitMindText, patchCard, setCell } from "./commands-blocks.js";
import { setConnectorLabel } from "./commands-connectors.js";
import { formatItems, holdsText, setContent, type TextHolder } from "./commands-format.js";
import type { EditorContext } from "./context.js";
import type { BoardView } from "./board-view.js";
import type { Point } from "./hit-test.js";
import { htmlToRich, richToHtml, sameRich } from "./rich-text.js";
import { fitFontSize } from "./text-fit.js";
import { cellLook, lookOf, type FieldLook } from "./text-field-look.js";
import { fittingText, limitField } from "./ui-limits.js";

type Target =
  | { kind: "rich"; id: string }
  | { kind: "frame"; id: string }
  | { kind: "label"; id: string; index: number | undefined; at: number }
  | { kind: "cell"; id: string; row: number; col: number }
  | { kind: "card"; id: string };

type PlainTarget = Exclude<Target, { kind: "rich" }>;

const PLAIN_LIMITS: Record<PlainTarget["kind"], number> = {
  cell: WHITEBOARD_LIMITS.cellChars,
  card: WHITEBOARD_LIMITS.cardTitleChars,
  frame: WHITEBOARD_LIMITS.frameNameChars,
  label: WHITEBOARD_LIMITS.connectorLabelChars
};

interface Session {
  target: Target;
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

export interface OpenOptions {
  selectAll?: boolean;
  isNew?: boolean;
  /** Edit this label of a connector. */
  label?: number;
  /** Add a label to a connector where it was double-clicked. */
  labelAt?: Point;
  /** Edit one table cell. */
  cell?: { row: number; col: number };
}

type Mark = "bold" | "italic" | "underline" | "strike";
const COMMANDS: Record<Mark, string> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strikeThrough"
};
const MARK_KEYS: Record<string, Mark> = { b: "bold", i: "italic", u: "underline" };

function storedSize(element: TextHolder): number {
  return element.kind === "shape" ? (element.fontSize ?? 16) : element.fontSize;
}

export interface TextEditorHooks {
  /** A mind-map key while typing in a node: the editor commits, then the board adds the node. */
  mindKey(id: string, key: "child" | "sibling"): void;
  /** ⌘K while typing: open the link editor (it keeps this field's selection). */
  linkKey(): void;
}

export class TextEditor {
  private session: Session | undefined;
  /** The field's selection while focus visits the link editor. */
  private savedRange: Range | undefined;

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
    const target = this.targetFor(spec, id, options);
    if (!target) return;
    const found = locate(spec, id);
    let original: string | WhiteboardText = "";
    let size = 13;
    if (target.kind === "rich" && found && holdsText(found.element)) {
      original = found.element.content ?? "";
      size = storedSize(found.element);
    } else if (target.kind === "frame")
      original = spec.frames.find((item) => item.id === id)?.name ?? "";
    else if (target.kind === "label")
      original =
        target.index === undefined
          ? ""
          : ((spec.connectors ?? []).find((item) => item.id === id)?.labels?.[target.index]?.text ??
            "");
    else if (target.kind === "cell" && found?.element.kind === "table") {
      original = found.element.rows[target.row]?.[target.col] ?? "";
      size = found.element.fontSize ?? 14;
    } else if (target.kind === "card" && found?.element.kind === "card") {
      original = found.element.title;
      size = 15;
    }
    const field =
      target.kind === "rich"
        ? this.richField(original)
        : this.plainField(contentText(original), target);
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
      if (next instanceof Element && next.closest("[data-keeps-editing]")) {
        this.savedRange = this.fieldRange();
        return;
      }
      this.commit();
    });
    this.context.layers.chrome.append(field);
    this.position();
    this.context.store.set({ editingId: id, selection: [id] }, "selection");
    if (target.kind === "rich") this.board.setHidden(id, true);
    // Focus now so keys typed right after the double-click land in the field.
    field.focus({ preventScroll: true });
    this.placeCaret(field, options.selectAll === true);
    requestAnimationFrame(() => {
      if (this.session?.field === field && this.context.layers.shadow.activeElement !== field)
        field.focus({ preventScroll: true });
    });
  }

  private targetFor(spec: WhiteboardSpec, id: string, options: OpenOptions): Target | undefined {
    const found = locate(spec, id);
    if (found?.element.locked) return undefined;
    if (options.cell && found?.element.kind === "table")
      return { kind: "cell", id, ...options.cell };
    if (found?.element.kind === "card") return { kind: "card", id };
    if (found && holdsText(found.element)) return { kind: "rich", id };
    if (spec.frames.some((item) => item.id === id)) return { kind: "frame", id };
    const connector = (spec.connectors ?? []).find((item) => item.id === id);
    if (!connector) return undefined;
    if (options.label !== undefined)
      return {
        kind: "label",
        id,
        index: options.label,
        at: connector.labels?.[options.label]?.at ?? 0.5
      };
    // No label index: add one (where double-clicked, else halfway), unless the line is full.
    const full = WHITEBOARD_LIMITS.connectorLabels;
    if ((connector.labels?.length ?? 0) >= full) {
      this.context.store.toast(`${full}/${full}`);
      return undefined;
    }
    const layout = options.labelAt ? connectorLayout(spec, connector) : undefined;
    const at = layout && options.labelAt ? connectorFractionAt(layout, options.labelAt) : 0.5;
    return { kind: "label", id, index: undefined, at };
  }

  private richField(content: string | WhiteboardText): HTMLDivElement {
    const field = document.createElement("div");
    field.className = "wb-editor-field is-rich";
    field.contentEditable = "true";
    field.spellcheck = true;
    field.setAttribute("role", "textbox");
    field.setAttribute("aria-multiline", "true");
    field.dataset.placeholder = "Type something…";
    field.innerHTML = richToHtml(content);
    field.classList.toggle("is-empty", !field.textContent);
    // Pasted text arrives plain: the board's own marks are the only formatting.
    field.addEventListener("paste", (event) => {
      event.preventDefault();
      const pasted = event.clipboardData?.getData("text/plain") ?? "";
      const fits = fittingText(field, pasted);
      // Inserting nothing would delete what is selected.
      if (fits) document.execCommand("insertText", false, fits);
    });
    return limitField(field, WHITEBOARD_LIMITS.textChars);
  }

  private plainField(text: string, target: PlainTarget): HTMLTextAreaElement {
    const field = document.createElement("textarea");
    const pill = target.kind === "frame" || target.kind === "label";
    field.className = `wb-editor-field${pill ? " is-pill" : target.kind === "cell" ? " is-cell" : " is-card"}`;
    field.value = text;
    field.spellcheck = true;
    field.rows = 1;
    field.placeholder =
      target.kind === "frame"
        ? "Frame name"
        : target.kind === "label"
          ? "Label"
          : target.kind === "card"
            ? "Card title"
            : "";
    return limitField(field, PLAIN_LIMITS[target.kind]);
  }

  private placeCaret(field: HTMLTextAreaElement | HTMLDivElement, selectAll: boolean): void {
    if (field instanceof HTMLTextAreaElement) {
      if (selectAll) field.select();
      else field.setSelectionRange(field.value.length, field.value.length);
      return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(field);
    if (!selectAll) range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  /** The field's current selection range, when it lies inside the field. */
  private fieldRange(): Range | undefined {
    const field = this.session?.field;
    const selection = window.getSelection();
    if (!field || !selection || selection.rangeCount === 0) return undefined;
    const range = selection.getRangeAt(0);
    return field.contains(range.commonAncestorContainer) ? range.cloneRange() : undefined;
  }

  /**
   * Link the selected words (or the whole text) — undefined unlinks, null
   * only returns the caret. False when no rich text is being edited.
   */
  applyLink(href: string | undefined | null): boolean {
    const field = this.session?.field;
    if (!(field instanceof HTMLDivElement)) return false;
    field.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (this.savedRange && selection) {
      selection.removeAllRanges();
      selection.addRange(this.savedRange);
    }
    this.savedRange = undefined;
    if (href === null) return true;
    const collapsed = !selection || selection.isCollapsed || !field.contains(selection.anchorNode);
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
    const selection = window.getSelection();
    const collapsed = !selection || selection.isCollapsed || !field.contains(selection.anchorNode);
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
      this.savedRange = this.fieldRange();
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

  private openNextCell(target: Extract<Target, { kind: "cell" }>, step: 1 | -1): void {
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
    const look = this.lookFor(spec, target);
    if (!look) return;
    this.layout(session, look);
  }

  private pillPoint(
    spec: WhiteboardSpec,
    target: Extract<Target, { kind: "frame" | "label" }>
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

  private lookFor(
    spec: WhiteboardSpec,
    target: Extract<Target, { kind: "rich" | "cell" | "card" }>
  ): FieldLook | undefined {
    const found = locate(spec, target.id);
    if (!found) return undefined;
    if (target.kind === "cell") {
      const cell = cellRect(spec, target.id, target.row, target.col);
      const table = targetBoardRect(spec, target.id);
      if (!cell || !table || found.element.kind === "stroke") return undefined;
      const box = {
        x: found.owner.box.x + found.element.box.x,
        y: found.owner.box.y + found.element.box.y
      };
      return cellLook(cell, found.element.rotation ?? 0, {
        x: box.x + found.element.box.width / 2,
        y: box.y + found.element.box.height / 2
      });
    }
    const frame = spec.frames.find((item) => item.id === found.owner.id);
    return lookOf(spec, found.owner, found.element, frame?.font);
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
    let next = spec;
    let abandoned = false;
    switch (target.kind) {
      case "frame":
        if (value.trim() && value !== original) next = patchFrame(spec, target.id, { name: value });
        break;
      case "label":
        if (value !== original)
          next = setConnectorLabel(spec, target.id, value, target.index, target.at);
        break;
      case "cell":
        // Untouched: leave the cell as the board holds it now (it may have been edited meanwhile).
        if (value !== original) next = setCell(spec, target.id, target.row, target.col, value);
        break;
      case "card":
        if (value !== original) next = patchCard(spec, target.id, { title: value });
        break;
      case "rich": {
        const element = locate(spec, target.id)?.element;
        if (element?.kind === "text" && !rich?.text.trim()) {
          next = isNew || contentText(original) ? deleteItems(spec, [target.id]) : spec;
          abandoned = isNew;
          break;
        }
        if (rich && !sameRich(original, rich)) next = setContent(spec, target.id, rich);
        const current = locate(next, target.id)?.element;
        // Keep the auto-fitted size the field showed, so nothing jumps on commit.
        const mind = isMindShape(current);
        if (
          !mind &&
          fitSize !== undefined &&
          holdsText(current) &&
          storedSize(current) !== fitSize
        ) {
          next = formatItems(next, [target.id], { fontSize: fitSize });
        }
        next = growText(next, target.id, typedHeight);
        // A mind node grows to its text instead of shrinking the font; its map re-lays out.
        if (mind) next = fitMindText(next, target.id);
        break;
      }
    }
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

/** Free text grows to fit what was typed (never shrinks under the user). */
function growText(spec: WhiteboardSpec, id: string, needed: number): WhiteboardSpec {
  const found = locate(spec, id);
  if (!found || found.element.kind !== "text" || needed <= found.element.box.height + 2)
    return spec;
  return resizeItem(spec, id, {
    x: found.owner.box.x + found.element.box.x,
    y: found.owner.box.y + found.element.box.y,
    width: found.element.box.width,
    height: Math.ceil(needed)
  });
}

function isMindShape(element: WhiteboardElement | undefined): boolean {
  return element?.kind === "shape" && element.mind === true;
}
