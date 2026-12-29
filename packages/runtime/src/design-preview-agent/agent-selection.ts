/**
 * The selected elements: their outlines over the page and the report of where
 * the primary one is.
 */

import { PAGE_OVERLAY_COLORS } from "./overlay-colors.js";
import {
  clearElementOutline,
  drawElementOutline,
  findElementBySelector
} from "./page-functions.js";
import type { DesignPreviewAgentMessage } from "./protocol.js";

const SELECTION_SLOT = "__mokunSelectionOverlay";
const selectionSlot = (index: number): string =>
  index === 0 ? SELECTION_SLOT : `${SELECTION_SLOT}${index}`;

export class PageSelection {
  /** Selectors of the selected elements, primary first: the host's `setSelection` or the user's picks. */
  selectors: string[] = [];
  /** Outlines drawn for the selection, so a shrunken selection clears the rest. */
  private outlined = 0;
  private frame = 0;
  /** Elements a change to the selection also reaches, and the primary they were set for. */
  private also: { of: string; selectors: string[] } | null = null;
  private alsoLayer: HTMLElement | null = null;
  /** Last reported selection box: unchanged boxes are not sent again. */
  private reported = "";

  constructor(
    private readonly win: Window,
    private readonly send: (msg: DesignPreviewAgentMessage) => void,
    private readonly beforePlace: () => void
  ) {}

  /** The next placement is reported even when the box is unchanged, and a clear is not. */
  forgetReport(): void {
    this.reported = "";
  }

  outlineAlsoChanged(selectors: string[]): void {
    const [primary] = this.selectors;
    this.also = primary && selectors.length > 0 ? { of: primary, selectors } : null;
    this.placeAlsoChanged();
  }

  /** One dashed box per element, in one host: told from the solid selection without its colour. */
  private placeAlsoChanged(): void {
    if (this.also && this.also.of !== this.selectors[0]) this.also = null;
    if (!this.also) {
      this.alsoLayer?.remove();
      this.alsoLayer = null;
      return;
    }
    const doc = this.win.document;
    if (!this.alsoLayer?.isConnected) {
      this.alsoLayer = doc.createElement("mokun-pick-overlay");
      this.alsoLayer.setAttribute("aria-hidden", "true");
      this.alsoLayer.style.cssText =
        "position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;" +
        "border:0;z-index:2147483646;pointer-events:none;display:block";
      doc.documentElement.appendChild(this.alsoLayer);
    }
    const root = this.alsoLayer.shadowRoot ?? this.alsoLayer.attachShadow({ mode: "open" });
    const boxes = this.also.selectors.flatMap((selector) => {
      const rect = findElementBySelector(selector)?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return [];
      const box = doc.createElement("div");
      box.style.cssText =
        "position:fixed;box-sizing:border-box;pointer-events:none;border-radius:2px;" +
        `border:2px dashed ${PAGE_OVERLAY_COLORS.selection};` +
        `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
      return [box];
    });
    root.replaceChildren(...boxes);
  }

  schedulePlace(): void {
    if (this.selectors.length === 0 || this.frame) return;
    this.frame = this.win.requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
    });
  }

  /** Outline the selected elements and tell the host where the primary is now. */
  place(): void {
    this.beforePlace();
    const viewport = { width: this.win.innerWidth, height: this.win.innerHeight };
    const boxes = this.selectors.map((selected) => {
      const el = findElementBySelector(selected);
      return el ? el.getBoundingClientRect() : null;
    });
    boxes.forEach((box, index) =>
      drawElementOutline(
        selectionSlot(index),
        box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null,
        false,
        PAGE_OVERLAY_COLORS
      )
    );
    for (let index = boxes.length; index < this.outlined; index++) {
      clearElementOutline(selectionSlot(index));
    }
    this.outlined = boxes.length;
    this.placeAlsoChanged();
    const primary = boxes[0] ?? null;
    // `setSelection` resets the signature: a host's own clear is not reported back, a collected selection that
    // shrank to nothing is.
    if (boxes.length === 0 && this.reported === "") return;
    const rect = primary
      ? {
          x: Math.round(primary.left),
          y: Math.round(primary.top),
          width: Math.round(primary.width),
          height: Math.round(primary.height)
        }
      : null;
    const sig = JSON.stringify([rect, viewport]);
    if (sig === this.reported) return;
    this.reported = sig;
    this.send({ type: "selectionRect", rect, viewport });
  }
}
