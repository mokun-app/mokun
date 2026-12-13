// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useBrowserReveal } from "./use-browser-reveal.js";

const scalar = (revealSeq: number) => ({ url: "http://localhost:5173/", revealSeq });

describe("useBrowserReveal", () => {
  it("opens the pane when revealSeq rises, not for an old value after a chat switch", () => {
    const open = vi.fn();
    const { rerender } = renderHook(
      ({ seq, session }) => useBrowserReveal(scalar(seq), session, open),
      { initialProps: { seq: 0, session: "s1" } }
    );
    expect(open).not.toHaveBeenCalled();
    rerender({ seq: 1, session: "s1" });
    expect(open).toHaveBeenCalledTimes(1);
    rerender({ seq: 5, session: "s2" });
    expect(open).toHaveBeenCalledTimes(1);
    rerender({ seq: 6, session: "s2" });
    expect(open).toHaveBeenCalledTimes(2);
  });
});
