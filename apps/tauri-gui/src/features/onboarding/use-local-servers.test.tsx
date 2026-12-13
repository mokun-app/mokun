import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalServer } from "../providers/local-servers.js";
import { useLocalServers } from "./use-local-servers.js";

const server = (name: string): LocalServer => ({
  kind: "vllm",
  name,
  baseUrl: "http://127.0.0.1:8000/v1",
  always: false,
  status: "running",
  models: ["alpha-7b"]
});

describe("useLocalServers", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("polls on an interval, rechecks at once and stops on unmount", async () => {
    const discover = vi.fn(async () => [server("first")]);
    const { result, unmount } = renderHook(() => useLocalServers(discover, 4_000));
    expect(result.current.servers).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.servers?.[0]?.name).toBe("first");
    expect(discover).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(discover).toHaveBeenCalledTimes(2);

    await act(async () => {
      result.current.recheck();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(discover).toHaveBeenCalledTimes(3);
    expect(result.current.rechecking).toBe(false);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(discover).toHaveBeenCalledTimes(3);
  });

  it("settles on none found when the first poll fails and keeps the list after a later failure", async () => {
    const discover = vi
      .fn<() => Promise<LocalServer[]>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([server("up")])
      .mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useLocalServers(discover, 1_000));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.servers).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(result.current.servers?.[0]?.name).toBe("up");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(result.current.servers?.[0]?.name).toBe("up");
  });
});
