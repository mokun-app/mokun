// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ResizeHandle, resizedWidth } from "./ResizeHandle.js";

function handle(grow: 1 | -1 = 1) {
  const onCommit = vi.fn();
  render(
    <ResizeHandle
      label="Resize sidebar"
      value={300}
      min={220}
      max={380}
      grow={grow}
      onCommit={onCommit}
    />
  );
  return { onCommit, el: screen.getByRole("separator", { name: "Resize sidebar" }) };
}

/** A scope owner with a width variable, a hand-driven frame clock and one handle. */
function scopedHandle(grow: 1 | -1 = 1) {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames[id - 1] = () => {};
  });
  const onCommit = vi.fn();
  const { container } = render(
    <div data-resize-scope="" style={{ "--cx-test-w": "300px" } as React.CSSProperties}>
      <ResizeHandle
        label="Resize sidebar"
        value={300}
        min={220}
        max={380}
        grow={grow}
        previewVar="--cx-test-w"
        onCommit={onCommit}
      />
    </div>
  );
  const scope = container.firstElementChild as HTMLElement;
  return {
    onCommit,
    scope,
    width: () => scope.style.getPropertyValue("--cx-test-w"),
    runFrames: () => frames.splice(0).forEach((callback) => callback(0)),
    el: screen.getByRole("separator", { name: "Resize sidebar" })
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ResizeHandle", () => {
  it("clamps drag travel into the range in the growth direction", () => {
    expect(resizedWidth(300, 50, 1, 220, 380)).toBe(350);
    expect(resizedWidth(300, 50, -1, 220, 380)).toBe(250);
    expect(resizedWidth(300, 500, 1, 220, 380)).toBe(380);
    expect(resizedWidth(300, -500, 1, 220, 380)).toBe(220);
    // A collapsed range (max below min) pins to min instead of inverting.
    expect(resizedWidth(300, 10, 1, 380, 200)).toBe(380);
  });

  it("exposes an accessible vertical separator with its range", () => {
    const { el } = handle();
    expect(el.getAttribute("aria-orientation")).toBe("vertical");
    expect(el.getAttribute("aria-valuenow")).toBe("300");
    expect(el.getAttribute("aria-valuemin")).toBe("220");
    expect(el.getAttribute("aria-valuemax")).toBe("380");
    expect(el.tabIndex).toBe(0);
  });

  it("steps with the arrow keys (Shift = larger) and commits each step", () => {
    const { el, onCommit } = handle(-1);
    fireEvent.keyDown(el, { key: "ArrowLeft" });
    expect(onCommit).toHaveBeenLastCalledWith(308);
    fireEvent.keyDown(el, { key: "ArrowRight", shiftKey: true });
    expect(onCommit).toHaveBeenLastCalledWith(268);
    fireEvent.keyDown(el, { key: "End" });
    expect(onCommit).toHaveBeenLastCalledWith(380);
  });

  it("resets to the default on double-click", () => {
    const { el, onCommit } = handle();
    fireEvent.doubleClick(el);
    expect(onCommit).toHaveBeenCalledWith(null);
  });

  it("moves the width variable once per frame during a drag and commits only on release", () => {
    const { el, scope, width, runFrames, onCommit } = scopedHandle();
    fireEvent.pointerDown(el, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 110, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 120, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 140, pointerId: 1 });
    expect(width()).toBe("300px");
    runFrames();
    expect(width()).toBe("340px");
    expect(scope.style.getPropertyValue("--cx-test-w")).toBe("340px");
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerMove(el, { clientX: 130, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: 130, pointerId: 1 });
    // Release writes the last width itself (no frame needed) and commits it once.
    expect(width()).toBe("330px");
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(330);
    runFrames();
    expect(width()).toBe("330px");
  });

  it("clamps the previewed width into the range", () => {
    const { el, width, runFrames, onCommit } = scopedHandle();
    fireEvent.pointerDown(el, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 900, pointerId: 1 });
    runFrames();
    expect(width()).toBe("380px");
    fireEvent.pointerUp(el, { pointerId: 1 });
    expect(onCommit).toHaveBeenCalledWith(380);
  });

  it("commits nothing when the drag ends where it started", () => {
    const { el, width, runFrames, onCommit } = scopedHandle();
    fireEvent.pointerDown(el, { button: 0, clientX: 50, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 80, pointerId: 1 });
    runFrames();
    fireEvent.pointerMove(el, { clientX: 50, pointerId: 1 });
    fireEvent.pointerUp(el, { pointerId: 1 });
    expect(onCommit).not.toHaveBeenCalled();
    expect(width()).toBe("300px");
  });

  it("restores the start width on Escape and ignores the rest of the gesture", () => {
    const { el, width, runFrames, onCommit } = scopedHandle();
    fireEvent.pointerDown(el, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 40, pointerId: 1 });
    runFrames();
    expect(width()).toBe("340px");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(width()).toBe("300px");
    fireEvent.pointerMove(el, { clientX: 70, pointerId: 1 });
    fireEvent.pointerUp(el, { pointerId: 1 });
    runFrames();
    expect(width()).toBe("300px");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits on pointercancel like a release", () => {
    const { el, onCommit } = scopedHandle();
    fireEvent.pointerDown(el, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: -30, pointerId: 1 });
    fireEvent.pointerCancel(el, { pointerId: 1 });
    expect(onCommit).toHaveBeenCalledWith(270);
  });
});
