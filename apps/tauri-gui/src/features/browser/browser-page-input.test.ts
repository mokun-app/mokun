import { describe, expect, it, vi } from "vitest";
import type { BrowserFrameView, BrowserPaneUserInput } from "../../domain/browser-pane.js";
import { newPageInputState, pageInputHandlers } from "./browser-page-input.js";
import { enqueueBrowserInput } from "./browser-input-pump.js";

const frame: BrowserFrameView = { seq: 1, src: "blob:x", width: 400, height: 200 };
const fitted = { left: 0, top: 0, width: 200, height: 100 };
const viewport = { width: 400, height: 200 };

function setup() {
  const sent: BrowserPaneUserInput[] = [];
  const shortcuts: string[] = [];
  const pageRef = { current: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } };
  const handlers = pageInputHandlers(
    frame,
    { pageRef: pageRef as never, fitted, viewport },
    (event) => sent.push(event),
    { state: newPageInputState(), platform: "windows", onShortcut: (s) => shortcuts.push(s) }
  );
  return { sent, shortcuts, handlers };
}

function pointer(over: Record<string, unknown> = {}) {
  const capture = vi.fn();
  return {
    event: {
      clientX: 100,
      clientY: 50,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault: vi.fn(),
      currentTarget: { focus: vi.fn(), setPointerCapture: capture, releasePointerCapture: vi.fn() },
      ...over
    } as never,
    capture
  };
}

function key(over: Record<string, unknown>) {
  const flags = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  return {
    ...flags,
    keyCode: 0,
    nativeEvent: { isComposing: false, code: "", ...flags, ...over },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...over
  } as never;
}

describe("page pointer input", () => {
  it("sends a middle press as down and up with the middle button, captured", () => {
    const { sent, handlers } = setup();
    const down = pointer({ button: 1 });
    handlers.onPointerDown?.(down.event);
    handlers.onPointerUp?.(pointer({ button: 1 }).event);
    expect(down.capture).toHaveBeenCalledWith(1);
    expect(sent).toEqual([
      { kind: "down", x: 200, y: 100, button: "middle", clickCount: 1 },
      { kind: "up", x: 200, y: 100, button: "middle", clickCount: 1 }
    ]);
  });

  it("carries modifiers and keeps a drag going outside the image", () => {
    const { sent, handlers } = setup();
    handlers.onPointerDown?.(pointer({ ctrlKey: true, shiftKey: true }).event);
    handlers.onPointerMove?.(pointer({ clientX: 900, clientY: -30 }).event);
    handlers.onPointerUp?.(pointer({ clientX: 900, clientY: -30 }).event);
    expect(sent[0]).toMatchObject({ kind: "down", modifiers: ["Control", "Shift"] });
    expect(sent[1]).toEqual({ kind: "move", x: 400, y: 0 });
    expect(sent[2]).toMatchObject({ kind: "up", x: 400, y: 0 });
  });

  it("counts a quick second press as a double click and never sends an up without a down", () => {
    const sent: BrowserPaneUserInput[] = [];
    let time = 0;
    const h = pageInputHandlers(
      frame,
      {
        pageRef: { current: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } } as never,
        fitted,
        viewport
      },
      (event) => sent.push(event),
      {
        state: newPageInputState(),
        platform: "windows",
        onShortcut: () => {},
        now: () => (time += 100)
      }
    );
    h.onPointerUp?.(pointer().event);
    expect(sent).toEqual([]);
    h.onPointerDown?.(pointer().event);
    h.onPointerUp?.(pointer().event);
    h.onPointerDown?.(pointer().event);
    expect(
      sent.filter((e) => e.kind === "down").map((e) => (e as { clickCount: number }).clickCount)
    ).toEqual([1, 2]);
  });
});

describe("page key and composition input", () => {
  it("keeps browser shortcuts for the pane and lets app hotkeys through untouched", () => {
    const { sent, shortcuts, handlers } = setup();
    const find = key({ key: "f", ctrlKey: true });
    handlers.onKeyDown?.(find);
    expect(shortcuts).toEqual(["find"]);
    // Ctrl+K belongs to the app: not sent to the page, not swallowed.
    const palette = key({ key: "k", ctrlKey: true, code: "KeyK" });
    handlers.onKeyDown?.(palette);
    expect(sent).toEqual([]);
    expect((palette as { stopPropagation: () => void }).stopPropagation).not.toHaveBeenCalled();
    // Other keys reach the page without stopping propagation.
    const letter = key({ key: "a" });
    handlers.onKeyDown?.(letter);
    expect(sent).toEqual([{ kind: "text", text: "a" }]);
    expect((letter as { stopPropagation: () => void }).stopPropagation).not.toHaveBeenCalled();
  });

  it("sends composition text and ends it, and drops key events during one", () => {
    const { sent, handlers } = setup();
    handlers.onCompositionUpdate?.({ data: "に" } as never);
    handlers.onCompositionEnd?.({ data: "日本" } as never);
    handlers.onKeyDown?.(key({ key: "a", nativeEvent: { isComposing: true } }));
    expect(sent).toEqual([
      { kind: "composition", text: "に" },
      { kind: "compositionEnd", text: "日本" }
    ]);
  });
});

describe("input queue", () => {
  it("collapses moves only and never merges or drops a down or an up", () => {
    const pending: BrowserPaneUserInput[] = [];
    enqueueBrowserInput(pending, { kind: "down", x: 1, y: 1, button: "left" });
    enqueueBrowserInput(pending, { kind: "move", x: 2, y: 2 });
    enqueueBrowserInput(pending, { kind: "move", x: 3, y: 3 });
    enqueueBrowserInput(pending, { kind: "up", x: 3, y: 3, button: "left" });
    enqueueBrowserInput(pending, { kind: "up", x: 3, y: 3, button: "left" });
    expect(pending.map((e) => e.kind)).toEqual(["down", "move", "up", "up"]);
    expect(pending[1]).toEqual({ kind: "move", x: 3, y: 3 });
  });
});
