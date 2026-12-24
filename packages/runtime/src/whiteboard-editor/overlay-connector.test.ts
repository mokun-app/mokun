// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { EditorContext } from "./context.js";
import { drawLinkDots, type ConnectorChromeCallbacks } from "./overlay-connector.js";

function setup(): {
  context: EditorContext;
  overlay: HTMLDivElement;
  hover: ReturnType<typeof vi.fn>;
} {
  const spec = normalizeWhiteboardSpec({
    elements: [{ id: "a", kind: "sticky", content: "A", x: 0, y: 0, w: 100, h: 100 }]
  }).spec;
  const overlay = document.createElement("div");
  document.body.append(overlay);
  const context = {
    store: { state: { spec, camera: { x: 0, y: 0, zoom: 1 } } },
    layers: { overlay },
    toScreen: (point: { x: number; y: number }) => point
  } as unknown as EditorContext;
  const hover = vi.fn();
  return { context, overlay, hover };
}

describe("side dots", () => {
  it("a dot replaced by a redraw does not report the pointer leaving (no hover redraw loop)", () => {
    const { context, overlay, hover } = setup();
    const callbacks = {
      onLinkDotHover: hover,
      onLinkDotDown: vi.fn()
    } as unknown as ConnectorChromeCallbacks;
    drawLinkDots(context, callbacks, "a", undefined);
    const dot = overlay.querySelector(".wb-link-dot")!;
    dot.dispatchEvent(new Event("pointerenter"));
    expect(hover).toHaveBeenLastCalledWith("top");
    // The overlay redraws: the old dot leaves the DOM, then reports a leave.
    overlay.replaceChildren();
    dot.dispatchEvent(new Event("pointerleave"));
    expect(hover).toHaveBeenCalledTimes(1);
  });

  it("a real leave still clears the preview", () => {
    const { context, overlay, hover } = setup();
    drawLinkDots(
      context,
      { onLinkDotHover: hover, onLinkDotDown: vi.fn() } as unknown as ConnectorChromeCallbacks,
      "a",
      undefined
    );
    overlay.querySelector(".wb-link-dot")!.dispatchEvent(new Event("pointerleave"));
    expect(hover).toHaveBeenLastCalledWith(undefined);
  });
});
