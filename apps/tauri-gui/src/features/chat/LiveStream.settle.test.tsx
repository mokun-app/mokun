// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { LiveStreamProvider, LiveTail } from "./LiveStream.js";

function tail(text: string | null, onSettling: (s: string | null) => void) {
  return (
    <LiveStreamProvider text={text} reasoning={null}>
      <LiveTail mode="light" revealMode="smooth" fontSize={14} onSettling={onSettling} />
    </LiveStreamProvider>
  );
}

describe("LiveTail settling", () => {
  it("paints nothing for a whitespace-only stream", () => {
    const { container } = render(tail("  \n ", vi.fn()));
    expect(container.querySelector('[data-role="streaming-answer"]')).toBeNull();
  });

  it("keeps the unrevealed rest mounted after the stream ends and reports it", () => {
    const onSettling = vi.fn();
    const text = "word ".repeat(40);
    const view = render(tail(text, onSettling));
    view.rerender(tail(null, onSettling));
    expect(view.container.querySelector('[data-role="streaming-answer"]')).not.toBeNull();
    expect(onSettling).toHaveBeenLastCalledWith(text);
  });

  it("ends the settling window when the reveal cannot advance", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 0);
    try {
      const onSettling = vi.fn();
      const text = "word ".repeat(40);
      const view = render(tail(text, onSettling));
      view.rerender(tail(null, onSettling));
      expect(onSettling).toHaveBeenLastCalledWith(text);
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(onSettling).toHaveBeenLastCalledWith(null);
      expect(view.container.querySelector('[data-role="streaming-answer"]')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
