import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDebouncedSave } from "./use-debounced-save.js";

afterEach(() => vi.useRealTimers());

describe("useDebouncedSave", () => {
  it("saves once after the delay and replaces an earlier pending save", () => {
    vi.useFakeTimers();
    const first = vi.fn();
    const second = vi.fn();
    const { result } = renderHook(() => useDebouncedSave(180));
    result.current.schedule(first);
    result.current.schedule(second);
    vi.advanceTimersByTime(180);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("flushes the pending save on unmount instead of dropping it", () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const { result, unmount } = renderHook(() => useDebouncedSave(180));
    result.current.schedule(save);
    unmount();
    expect(save).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not flush a cancelled save", () => {
    const save = vi.fn();
    const { result, unmount } = renderHook(() => useDebouncedSave(180));
    result.current.schedule(save);
    result.current.cancel();
    unmount();
    expect(save).not.toHaveBeenCalled();
  });
});
