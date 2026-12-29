/** What stands in front of the prompt: boxes over the screen, and asks in the prompt's own place. */

import type {
  Component,
  Focusable,
  OverlayHandle,
  TUI,
  TuiMouseEvent,
  TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { padTo } from "./ui/lines.js";
import { BOX_HEIGHT_SHARE } from "./ui/panel.js";

/** Share of the terminal's columns a box over the screen takes. @provenance design */
const BOX_WIDTH_SHARE = 0.8;
/** Columns it keeps on a narrow terminal. @provenance design */
const BOX_MIN_COLUMNS = 40;

/** Time a docked box takes no click: it appears where the person may be about to press. @provenance design */
export const SETTLE_MS = 400;

interface Box {
  component: Component;
  /** Null for a docked one, which the layout draws. */
  handle: OverlayHandle | null;
}

/**
 * A box over the screen in the middle of its rows. What is left beside it is blank, so that no
 * half line of the chat runs into its edges.
 */
export class Cover implements Component, Focusable {
  private left = 0;
  private columns = 0;

  constructor(readonly inner: Component) {}

  get focused(): boolean {
    return "focused" in this.inner && (this.inner as Component & Focusable).focused;
  }

  set focused(value: boolean) {
    if ("focused" in this.inner) (this.inner as Component & Focusable).focused = value;
  }

  invalidate(): void {
    this.inner.invalidate();
  }

  handleInput(data: string): void {
    this.inner.handleInput?.(data);
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const x = event.x - this.left;
    if (event.type !== "wheel" && (x < 0 || x >= this.columns)) return undefined;
    return this.inner.handleMouse?.({ ...event, x, width: this.columns });
  }

  render(width: number): string[] {
    const wanted = Math.max(BOX_MIN_COLUMNS, Math.floor(width * BOX_WIDTH_SHARE));
    this.columns = Math.min(width, wanted);
    this.left = Math.floor((width - this.columns) / 2);
    const before = " ".repeat(this.left);
    const after = " ".repeat(width - this.left - this.columns);
    return this.inner.render(this.columns).map((row) => before + padTo(row, this.columns) + after);
  }
}

export class Boxes {
  private readonly open: Box[] = [];
  private dockedAt = 0;

  constructor(
    private readonly tui: TUI,
    /** Who gets the keys once nothing is open. */
    private readonly prompt: () => Component | null
  ) {}

  any(): boolean {
    return this.open.length > 0;
  }

  /** The box in the prompt's place; one over the screen leaves it standing behind. */
  docked(): Component | null {
    return this.open.findLast((box) => !box.handle)?.component ?? null;
  }

  show(component: Component, docked: boolean): () => void {
    const under = this.open.at(-1);
    const box: Box = { component, handle: docked ? null : this.overlay(component) };
    under?.handle?.setHidden(true);
    this.open.push(box);
    if (docked) {
      this.dockedAt = Date.now();
      this.tui.setFocus(component);
    }
    this.tui.requestRender();
    return () => this.close(box);
  }

  private overlay(component: Component): OverlayHandle {
    return this.tui.showOverlay(new Cover(component), {
      width: "100%",
      maxHeight: `${BOX_HEIGHT_SHARE * 100}%`,
      anchor: "center"
    });
  }

  private close(box: Box): void {
    const at = this.open.indexOf(box);
    if (at < 0) return;
    this.open.splice(at, 1);
    box.handle?.hide();
    this.focusTop();
  }

  private focusTop(): void {
    const top = this.open.at(-1);
    if (top?.handle) {
      top.handle.setHidden(false);
      top.handle.focus();
    } else this.tui.setFocus(top?.component ?? this.prompt());
    this.tui.requestRender();
  }

  closeAll(): void {
    for (const { handle } of this.open.splice(0)) handle?.hide();
    this.focusTop();
  }

  /** Escape on the top box, so that a box with its own meaning for it keeps it. */
  dismissTop(): void {
    this.open.at(-1)?.component.handleInput?.("\x1b");
  }

  /** A press this soon was meant for what stood here before. */
  settling(): boolean {
    return Date.now() - this.dockedAt < SETTLE_MS;
  }
}

/** The place in the layout where a docked box is drawn. */
export class Dock implements Component {
  constructor(private readonly boxes: Boxes) {}

  invalidate(): void {
    this.boxes.docked()?.invalidate();
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const pressed = event.type === "press" || event.type === "click";
    if (pressed && this.boxes.settling()) return { handled: true };
    return this.boxes.docked()?.handleMouse?.(event);
  }

  render(width: number): string[] {
    return [...(this.boxes.docked()?.render(width) ?? [])];
  }
}
