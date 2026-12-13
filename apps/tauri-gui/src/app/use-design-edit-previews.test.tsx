// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it } from "vitest";

import type { DesignEditAnswer, DesignEditRequest } from "./design-edit-requests.js";
import { useEditPreviews } from "./use-design-edit-previews.js";

const style = (selector: string, color: string): DesignEditRequest => ({
  kind: "style",
  selector,
  props: { color }
});

describe("useEditPreviews", () => {
  it("asks a preview sent in a new session while the old session's request is still on its way", async () => {
    const asked: string[] = [];
    const releases: Array<() => void> = [];
    const ask = (change: DesignEditRequest): Promise<DesignEditAnswer> => {
      asked.push(change.kind === "style" ? change.selector : change.kind);
      return new Promise((resolve) => releases.push(() => resolve({ css: "x" })));
    };
    const { result } = renderHook(() => {
      const session = useRef(0);
      return { previews: useEditPreviews({ ask, session, onError: () => {} }), session };
    });

    act(() => result.current.previews.send("style", style("a", "red")));
    expect(asked).toEqual(["a"]);

    // The editor closes and a new one opens while that request is on its way.
    act(() => {
      result.current.session.current += 1;
      result.current.previews.reset();
    });
    act(() => result.current.previews.send("style", style("b", "blue")));
    await act(async () => {
      releases.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(asked).toEqual(["a", "b"]);
    await act(async () => {
      releases.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(result.current.previews.css).toBe("x");
  });
});
