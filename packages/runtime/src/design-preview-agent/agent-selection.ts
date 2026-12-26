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
