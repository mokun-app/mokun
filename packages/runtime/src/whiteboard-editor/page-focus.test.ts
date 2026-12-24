import { describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { enterPageElement, pageTileRect, type PageFocusContext } from "./page-focus.js";

const HOME = "chat-1/artifacts/shop/home.html";

const spec = normalizeWhiteboardSpec({
  elements: [
    {
      id: "home",
      kind: "page",
      page: HOME,
      device: "phone",
      x: 100,
      y: 50,
      width: 400,
      height: 300
    },
    { id: "note", kind: "sticky", text: "hi", x: 0, y: 0 }
  ]
}).spec;

function context(host: PageFocusContext["host"]): PageFocusContext {
  // Camera: zoom 0.5, panned by (10, 20); the viewport starts at (200, 80) in the window.
  return {
    host,
    viewportRect: () => ({ left: 200, top: 80 }),
    screenRect: (rect) => ({
      x: rect.x * 0.5 + 10,
      y: rect.y * 0.5 + 20,
      width: rect.width * 0.5,
      height: rect.height * 0.5
    })
  };
}

describe("enterPageElement", () => {
  it("tells a focusing host the page, device and the tile's rect in client coordinates", () => {
    const focusPage = vi.fn();
    expect(enterPageElement(context({ focusPage }), spec, "home")).toBe(true);
    expect(focusPage).toHaveBeenCalledWith(HOME, "phone", {
      x: 260,
      y: 125,
      width: 200,
      height: 150
    });
  });

  it("does nothing for another element, an unknown id, or a host without the hook", () => {
    const focusPage = vi.fn();
    expect(enterPageElement(context({ focusPage }), spec, "note")).toBe(false);
    expect(enterPageElement(context({ focusPage }), spec, "ghost")).toBe(false);
    expect(enterPageElement(context({}), spec, "home")).toBe(false);
    expect(focusPage).not.toHaveBeenCalled();
    expect(pageTileRect(context({}), spec, "ghost")).toBeUndefined();
  });
});
