/**
 * Direct manipulation of the selected element in the shown page (Edit mode):
 * drag it among its siblings to reorder, drag a spacing handle (margin outside
 * the box, padding inside), drag a resize handle, and with several elements
 * selected press an align button. While the pointer is down the page shows the
 * result at once and nothing leaves the page; on release ONE `directEdit`
 * message goes to the host, which writes it (`editDesignPage`). Spacing and
 * resize show through a preview stylesheet of their own that the host's next
 * `setPreviewStyles` replaces with the saved rules; a reorder moves the
 * element in the shown document. Gestures need the host's `setDirectEdit`, no
 * pick mode that is not sticky (a sticky edit mode keeps its selection, so the
 * gestures work in it) and no text being typed. A press that does not move
 * stays a click for the agent; a click that ends a gesture is swallowed.
 */

import type { DirectEdit } from "../design/design-direct-edit.js";
import {
  parsePickedElement,
  pickedElementSelector
} from "../tools/browser-pane/browser-pane-pick-reference.js";
import {
  alignParts,
  handleParts,
  insideBox,
  partAt,
  unionBox,
  type Drop,
  type Part
} from "./direct-edit-geometry.js";
import {
  beginDrag,
  gestureParts,
  rectOf,
  resizedSides,
  updateDrag,
  type Drag
} from "./direct-edit-gesture.js";
import { paintDirectParts } from "./direct-edit-paint.js";
import { copyPreview, renderPreview, type Preview } from "./direct-edit-preview.js";
import { ariaOf, describeElement, findElementBySelector } from "./page-functions.js";
import type { DesignPreviewAgentMessage } from "./protocol.js";

/** What the manipulation reads of the agent and how it reports back. */
export interface ManipulationHost {
  /** A pick mode that takes presses for picking (an edit mode that is not sticky, reference, comment). */
  picking(): boolean;
  /** A gesture began: the hover outline of what a click would pick goes. */
  gestureStarted(): void;
  selections(): string[];
  editingText(): boolean;
  /** The selected elements now have these selectors (a reorder changed their position). */
  reselect(selectors: string[]): void;
  send(message: DesignPreviewAgentMessage): void;
}

const CURSORS: Record<string, string> = {
  "resize:e": "ew-resize",
  "resize:s": "ns-resize",
  "resize:se": "nwse-resize",
  "margin:left": "ew-resize",
  "margin:right": "ew-resize",
  "padding:left": "ew-resize",
  "padding:right": "ew-resize",
  "margin:top": "ns-resize",
  "margin:bottom": "ns-resize",
  "padding:top": "ns-resize",
  "padding:bottom": "ns-resize",
  move: "grab"
};

/** The picker's selector for an element, as the host and the runtime know it. */
function selectorOf(el: Element): string {
  const facts = describeElement(el);
  const picked = facts ? parsePickedElement(facts, ariaOf(el)) : null;
  return picked ? pickedElementSelector(picked.path) : "";
}

function consume(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

export class DirectManipulation {
  private enabled = false;
  private drag: Drag | null = null;
  private preview: Preview = new Map();
  private cursor = false;
  /** The click that follows the release of a gesture that changed something is no pick. */
  private swallowClick = false;

  constructor(
    private readonly win: Window,
    private readonly host: ManipulationHost
  ) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancel();
    this.refresh();
  }

  /** The host shows the saved rules: ours (and the gesture in flight) is over. */
  clearPreview(): void {
    this.preview = new Map();
    renderPreview(this.win.document, this.preview);
  }

  start(): void {
    for (const kind of ["pointermove", "mousemove"]) {
      this.win.addEventListener(kind, (event) => this.onMove(event as MouseEvent), true);
    }
    this.win.addEventListener("pointercancel", () => this.cancel(), true);
    this.win.addEventListener("blur", () => this.cancel());
  }

  private get active(): boolean {
    return (
      this.enabled &&
      !this.host.picking() &&
      !this.host.editingText() &&
      this.host.selections().length > 0
    );
  }

  /** The selected elements of the shown document (none when one is gone, or sits in a shadow root or frame). */
  private targets(): HTMLElement[] {
    const doc = this.win.document;
    const found = this.host.selections().map((selector) => findElementBySelector(selector));
    const ours = found.every(
      (el): el is HTMLElement =>
        el instanceof (this.win as typeof window).HTMLElement &&
        el.ownerDocument === doc &&
        el.getRootNode() === doc
    );
    return ours ? found : [];
  }

  private parts(): Part[] {
    const targets = this.targets();
    const first = targets[0];
    if (!first) return [];
    if (targets.length === 1) {
      const display = this.win.getComputedStyle(first).display;
      return handleParts(rectOf(first), { resize: display !== "inline" && display !== "contents" });
    }
    const parent = first.parentElement;
    if (!parent || targets.some((el) => el.parentElement !== parent)) return [];
    const viewport = { width: this.win.innerWidth, height: this.win.innerHeight };
    return alignParts(unionBox(targets.map(rectOf))!, viewport);
  }

  /** The part under a point; the body of a single selected element counts as the one that moves it. */
  private hit(x: number, y: number): string | null {
    const part = partAt(this.parts(), x, y);
    if (part) return part.id;
    const targets = this.targets();
    return targets.length === 1 && insideBox(rectOf(targets[0]!), x, y) ? "move" : null;
  }

  /** A pointer press or release the page must not see; true when the manipulation took it. */
  press(event: MouseEvent): boolean {
    if (!event.isTrusted || event.button !== 0) return false;
    if (event.type === "click" && this.swallowClick) {
      this.swallowClick = false;
      consume(event);
      return true;
    }
    if (event.type === "pointerdown") this.swallowClick = false;
    if (event.type === "pointerup") {
      if (!this.drag) return false;
      consume(event);
      this.finish(event.clientX, event.clientY);
      return true;
    }
    if (event.type !== "pointerdown" || !this.active) return false;
    const id = this.hit(event.clientX, event.clientY);
    const el = this.targets()[0];
    if (!id || !el) return false;
    const target = { el, selector: this.host.selections()[0]! };
    const at = { x: event.clientX, y: event.clientY };
    this.drag = beginDrag(this.win, id, at, target, copyPreview(this.preview));
    this.host.gestureStarted();
    consume(event);
    return true;
  }

  /** Esc cancels a gesture in flight instead of leaving the selection. */
  key(event: KeyboardEvent): boolean {
    if (!this.drag || event.key !== "Escape") return false;
    consume(event);
    this.cancel();
    return true;
  }

  private onMove(event: MouseEvent): void {
    if (!event.isTrusted) return;
    const drag = this.drag;
    if (!drag) {
      if (event.type === "pointermove") this.hover(event.clientX, event.clientY);
      return;
    }
    consume(event);
    if (event.type !== "pointermove") return;
    // The release happened where the page could not see it.
    if (event.buttons === 0) return this.cancel();
    const props = updateDrag(drag, { x: event.clientX, y: event.clientY });
    if (props && "selector" in drag) {
      this.preview.set(drag.selector, { ...this.preview.get(drag.selector), ...props });
      renderPreview(this.win.document, this.preview);
    }
    this.refresh();
  }

  private finish(x: number, y: number): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    this.swallowClick =
      drag.kind === "move"
        ? drag.started
        : drag.kind !== "button" && (drag.dx !== 0 || drag.dy !== 0);
    if (drag.kind === "button") {
      if (this.hit(x, y) === drag.id) this.sendAlign(drag.id);
    } else if (drag.kind === "move") {
      if (drag.drop) this.commitMove(drag.el, drag.drop);
    } else if (drag.kind === "spacing") {
      if (drag.value === drag.start) this.restore(drag.preview);
      else {
        const sides = { [drag.side]: `${drag.value}px` };
        this.sendEdit({ kind: "spacing", selector: drag.selector, [drag.spacing]: sides });
      }
    } else {
      const sizes = resizedSides(drag);
      if (Object.keys(sizes).length === 0) this.restore(drag.preview);
      else this.sendEdit({ kind: "resize", selector: drag.selector, ...sizes });
    }
    this.refresh();
  }

  private sendEdit(edit: DirectEdit, selection?: string[]): void {
    this.host.send({ type: "directEdit", edit, ...(selection ? { selection } : {}) });
  }

  private commitMove(el: HTMLElement, drop: Drop): void {
    const anchor = el.parentElement?.children[drop.index];
    if (!anchor) return;
    const selector = selectorOf(el);
    const relativeTo = selectorOf(anchor);
    if (drop.position === "before") anchor.before(el);
    else anchor.after(el);
    const next = selectorOf(el);
    this.host.reselect([next]);
    this.sendEdit({ kind: "reorder", selector, relativeTo, position: drop.position }, [next]);
  }

  private sendAlign(id: string): void {
    const parent = this.targets()[0]?.parentElement;
    const [, axis, mode] = id.split(":");
    if (!parent) return;
    const { display, flexDirection } = this.win.getComputedStyle(parent);
    this.sendEdit({
      kind: "align",
      selectors: this.host.selections(),
      axis: axis as "x" | "y",
      mode: mode as "start" | "center" | "end" | "distribute",
      container: { display, ...(display.includes("flex") ? { direction: flexDirection } : {}) }
    });
  }

  private cancel(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag) this.restore(drag.preview);
    this.refresh();
  }

  private restore(preview: Preview): void {
    this.preview = preview;
    renderPreview(this.win.document, this.preview);
  }

  private hover(x: number, y: number): void {
    const root = this.win.document.documentElement;
    const cursor = this.active ? CURSORS[this.hit(x, y) ?? ""] : undefined;
    if (cursor) {
      root.style.setProperty("cursor", cursor, "important");
      this.cursor = true;
    } else if (this.cursor) {
      root.style.removeProperty("cursor");
      this.cursor = false;
    }
  }

  /** Draw the handles (or the gesture in flight) for the selection as it is now. */
  refresh(): void {
    if (!this.active && !this.drag) return paintDirectParts(this.win.document, []);
    const drag = this.drag;
    const target = this.targets()[0];
    const extra = drag ? gestureParts(drag, target ? rectOf(target) : null) : [];
    paintDirectParts(this.win.document, this.parts().concat(extra));
  }
}
