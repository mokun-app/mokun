// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useDebouncedAsync } from "./use-debounced-async.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useDebouncedAsync", () => {
  it("answers with nothing when the lookup rejects, instead of staying pending", async () => {
    const { result } = renderHook(() =>
      useDebouncedAsync<string>("k", () => Promise.reject(new Error("offline")), 10)
    );
    expect(result.current).toEqual({ value: null, pending: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(result.current).toEqual({ value: null, pending: false });
  });

  it("answers the latest key", async () => {
    const { result, rerender } = renderHook(
      ({ key }: { key: string }) => useDebouncedAsync(key, async () => key.toUpperCase(), 10),
      { initialProps: { key: "a" } }
    );
    rerender({ key: "b" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(result.current).toEqual({ value: "B", pending: false });
  });
});
