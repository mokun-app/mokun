// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useStableActions } from "./stable-actions.js";

interface Bag {
  onCopy: (text: string) => void;
  workspaceRoot?: string | null;
  port?: { artifacts: string[]; open: (path: string) => string; label: string };
}

describe("useStableActions", () => {
  it("keeps one identity while only closure identities change", () => {
    const { result, rerender } = renderHook(({ bag }: { bag: Bag }) => useStableActions(bag), {
      initialProps: { bag: { onCopy: () => {}, workspaceRoot: "/w" } }
    });
    const first = result.current;
    rerender({ bag: { onCopy: () => {}, workspaceRoot: "/w" } });
    expect(result.current).toBe(first);
  });

  it("calls the latest handler, not the one it was built from", () => {
    const early = vi.fn();
    const late = vi.fn();
    const { result, rerender } = renderHook(({ bag }: { bag: Bag }) => useStableActions(bag), {
      initialProps: { bag: { onCopy: early } }
    });
    const stable = result.current!;
    rerender({ bag: { onCopy: late } });
    stable.onCopy("text");
    expect(early).not.toHaveBeenCalled();
    expect(late).toHaveBeenCalledWith("text");
  });

  it("reaches nested port handlers with their owner as this", () => {
    const artifacts = ["a"];
    const make = (tag: string): Bag => ({
      onCopy: () => {},
      port: {
        artifacts,
        label: "reveal",
        open(this: { label: string }, path: string) {
          return `${tag}:${this.label}:${path}`;
        }
      }
    });
    const { result, rerender } = renderHook(({ bag }: { bag: Bag }) => useStableActions(bag), {
      initialProps: { bag: make("one") }
    });
    const first = result.current;
    rerender({ bag: make("two") });
    expect(result.current).toBe(first);
    expect(result.current?.port?.open("p")).toBe("two:reveal:p");
  });

  it("replaces the object when a handler appears or disappears", () => {
    const { result, rerender } = renderHook(({ bag }: { bag: Bag }) => useStableActions(bag), {
      initialProps: { bag: { onCopy: () => {} } as Bag }
    });
    const first = result.current;
    rerender({ bag: { onCopy: () => {}, port: { artifacts: [], open: () => "", label: "l" } } });
    expect(result.current).not.toBe(first);
    expect(typeof result.current?.port?.open).toBe("function");
  });

  it("replaces the object when a data value changes", () => {
    const { result, rerender } = renderHook(({ bag }: { bag: Bag }) => useStableActions(bag), {
      initialProps: { bag: { onCopy: () => {}, workspaceRoot: "/a" } as Bag }
    });
    const first = result.current;
    rerender({ bag: { onCopy: () => {}, workspaceRoot: "/b" } });
    expect(result.current).not.toBe(first);
    expect(result.current?.workspaceRoot).toBe("/b");
  });

  it("passes undefined through", () => {
    const { result } = renderHook(() => useStableActions<Bag>(undefined));
    expect(result.current).toBeUndefined();
  });
});
