// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useWindowWidth } from "./app-chrome.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useWindowWidth", () => {
  it("applies one width per frame, the last one", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
    vi.stubGlobal("cancelAnimationFrame", () => {});
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useWindowWidth();
    });
    const before = renders;
    for (const width of [900, 910, 920]) {
      window.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
    }
    expect(renders).toBe(before);
    expect(frames).toHaveLength(1);
    act(() => frames[0]?.(0));
    expect(result.current).toBe(920);
    expect(renders).toBe(before + 1);
  });
});
