// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignPickedMessage } from "../../app/use-design-frame.js";
import { useCanvasReferencePick } from "./use-canvas-reference-pick.js";

const element = { tag: "h1" } as never;
const message = (count = 1, collecting = false): DesignPickedMessage => ({
  type: "picked",
  purpose: "reference",
  element,
  selector: "h1",
  label: "Heading",
  elements: Array.from({ length: count }, () => element),
  ...(collecting ? { collecting: true } : {})
});
const view = { slide: { index: 1, total: 4 } };
const readView = () => view;

describe("useCanvasReferencePick", () => {
  it("asks at once for a plain click, with the view, and ends Select", async () => {
    const ask = vi.fn(async () => null);
    const { result } = renderHook(() =>
      useCanvasReferencePick({ ask, pinned: "artifacts/a.html" })
    );
    act(() => result.current.toggle());
    expect(result.current.picking).toBe(true);
    const epoch = result.current.epoch;
    await act(async () => result.current.onPicked(message(), "artifacts/a.html", readView));
    expect(ask).toHaveBeenCalledWith("artifacts/a.html", message(), view);
    expect(result.current.picking).toBe(false);
    expect(result.current.epoch).toBeGreaterThan(epoch);
  });

  it("shows the refusal of an ask", async () => {
    const ask = vi.fn(async () => "The element could not be referenced.");
    const { result } = renderHook(() => useCanvasReferencePick({ ask, pinned: "a.html" }));
    act(() => result.current.toggle());
    await act(async () => result.current.onPicked(message(1), "a.html", readView));
    expect(result.current.error).toBe("The element could not be referenced.");
  });

  it("collects on a modifier click, keeps Select on and asks for all of them from the chip", async () => {
    const ask = vi.fn(async () => null);
    const { result } = renderHook(() => useCanvasReferencePick({ ask, pinned: "a.html" }));
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(1, true), "a.html", readView));
    expect(ask).not.toHaveBeenCalled();
    expect(result.current.picking).toBe(true);
    act(() => result.current.onPicked(message(3, true), "a.html", readView));
    expect(result.current.collection?.count).toBe(3);
    expect(ask).not.toHaveBeenCalled();

    let reason: string | null | undefined;
    await act(async () => {
      reason = await result.current.collection?.ask();
    });
    expect(reason).toBeNull();
    expect(ask).toHaveBeenCalledWith("a.html", message(3, true), view);
    expect(result.current.picking).toBe(false);
    expect(result.current.collection).toBeNull();
  });

  it("treats a plain click after collecting as a finished pick: it asks for that one and drops the chip", async () => {
    const ask = vi.fn(async () => null);
    const { result } = renderHook(() => useCanvasReferencePick({ ask, pinned: "a.html" }));
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(2, true), "a.html", readView));
    await act(async () => result.current.onPicked(message(1), "a.html", readView));
    expect(ask).toHaveBeenCalledWith("a.html", message(1), view);
    expect(result.current.collection).toBeNull();
    expect(result.current.picking).toBe(false);
  });

  it("keeps the chip when the ask is refused, and Cancel drops it", async () => {
    const ask = vi.fn(async () => "refused");
    const { result } = renderHook(() => useCanvasReferencePick({ ask, pinned: "a.html" }));
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(2, true), "a.html", readView));
    await act(async () => {
      await result.current.collection?.ask();
    });
    expect(result.current.collection?.count).toBe(2);
    act(() => result.current.collection?.cancel());
    expect(result.current.collection).toBeNull();
    expect(result.current.picking).toBe(false);
  });

  it("leaves the chip when the page lost the last element, and Select ends with the pinned file", () => {
    const { result, rerender } = renderHook(
      ({ pinned }) => useCanvasReferencePick({ ask: vi.fn(async () => null), pinned }),
      { initialProps: { pinned: "a.html" } }
    );
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(1, true), "a.html", readView));
    act(() => result.current.onSelectionEmptied());
    expect(result.current.collection).toBeNull();
    expect(result.current.picking).toBe(true);
    rerender({ pinned: "b.html" });
    expect(result.current.picking).toBe(false);
  });

  it("quick-edits the collected elements with the view, then ends Select like an ask does", async () => {
    const quickEdit = vi.fn(async () => null);
    const { result } = renderHook(() =>
      useCanvasReferencePick({ ask: vi.fn(), quickEdit, pinned: "a.html" })
    );
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(3, true), "a.html", readView));
    let reason: string | null | undefined = "unset";
    await act(async () => {
      reason = await result.current.collection?.quickEdit?.("more air");
    });
    expect(reason).toBeNull();
    expect(quickEdit).toHaveBeenCalledWith("a.html", message(3, true), view, "more air");
    expect(result.current.collection).toBeNull();
    expect(result.current.picking).toBe(false);
  });

  it("keeps the chip when a quick edit fails, and offers none without a port", async () => {
    const quickEdit = vi.fn(async () => "Could not send.");
    const { result } = renderHook(() =>
      useCanvasReferencePick({ ask: vi.fn(), quickEdit, pinned: "a.html" })
    );
    act(() => result.current.toggle());
    act(() => result.current.onPicked(message(2, true), "a.html", readView));
    let reason: string | null | undefined;
    await act(async () => {
      reason = await result.current.collection?.quickEdit?.("x");
    });
    expect(reason).toBe("Could not send.");
    expect(result.current.collection?.count).toBe(2);

    const plain = renderHook(() => useCanvasReferencePick({ ask: vi.fn(), pinned: "a.html" }));
    act(() => plain.result.current.toggle());
    act(() => plain.result.current.onPicked(message(2, true), "a.html", readView));
    expect(plain.result.current.collection?.quickEdit).toBeUndefined();
  });
});
