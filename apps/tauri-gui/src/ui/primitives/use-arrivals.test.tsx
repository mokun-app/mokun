import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useArrivals } from "./use-arrivals.js";

const arrivals = (initial: string[], options?: { fromEmpty?: boolean }) =>
  renderHook(({ keys }) => useArrivals(keys, options), { initialProps: { keys: initial } });

describe("useArrivals", () => {
  it("does not animate the first population or a hydration from empty", () => {
    const { result, rerender } = arrivals([]);
    rerender({ keys: ["a", "b"] });
    expect([...result.current]).toEqual([]);
    const mounted = arrivals(["a", "b"]);
    expect([...mounted.result.current]).toEqual([]);
  });

  it("marks rows appended after a known row, and keeps them marked", () => {
    const { result, rerender } = arrivals(["a", "b"]);
    rerender({ keys: ["a", "b", "c"] });
    expect([...result.current]).toEqual(["c"]);
    rerender({ keys: ["a", "b", "c"] });
    rerender({ keys: ["a", "b", "c", "d"] });
    expect([...result.current]).toEqual(["c", "d"]);
  });

  it("ignores an older page prepended above and a list swapped for another", () => {
    const { result, rerender } = arrivals(["c", "d"]);
    rerender({ keys: ["a", "b", "c", "d"] });
    expect([...result.current]).toEqual([]);
    rerender({ keys: ["x", "y"] });
    expect([...result.current]).toEqual([]);
  });

  it("counts the first row of a list mounted empty when asked", () => {
    const { result, rerender } = arrivals([], { fromEmpty: true });
    rerender({ keys: ["q1"] });
    expect([...result.current]).toEqual(["q1"]);
  });
});
