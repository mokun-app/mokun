// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserLaunchpadView, LaunchpadScriptView } from "../../domain/browser-launchpad.js";
import { fakePort } from "./browser-test-support.js";
import { START_RECHECK_DELAYS_MS, useBrowserLaunchpad } from "./use-browser-launchpad.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const script: LaunchpadScriptView = {
  name: "web",
  command: "npm run web",
  script: "vite",
  port: 5173
};
const before: BrowserLaunchpadView = { servers: [], scripts: [script], recent: [] };
const after: BrowserLaunchpadView = {
  servers: [
    {
      url: "http://localhost:5173/",
      port: 5173,
      taskId: "t1",
      command: "vite",
      startedAt: 1,
      scriptName: "web"
    }
  ],
  scripts: [{ ...script, taskId: "t1" }],
  recent: []
};

describe("useBrowserLaunchpad", () => {
  it("asks when it becomes active and not at all while hidden", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(before);
    const { result, rerender } = renderHook(
      ({ active }) => useBrowserLaunchpad(port, active, true, "s1"),
      { initialProps: { active: false } }
    );
    expect(port.launchpad).not.toHaveBeenCalled();
    rerender({ active: true });
    await waitFor(() => expect(result.current.launchpad).toEqual(before));
    expect(port.launchpad).toHaveBeenCalledTimes(1);
  });

  it("keeps its servers while a page is open without asking again, and asks when idle returns", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(after);
    const { result, rerender } = renderHook(
      ({ idle }) => useBrowserLaunchpad(port, true, idle, "s1"),
      { initialProps: { idle: true } }
    );
    await waitFor(() => expect(result.current.launchpad).toEqual(after));
    rerender({ idle: false });
    expect(port.launchpad).toHaveBeenCalledTimes(1);
    expect(result.current.launchpad).toEqual(after);
    rerender({ idle: true });
    await waitFor(() => expect(port.launchpad).toHaveBeenCalledTimes(2));
  });

  it("starts a script and asks again until its port listens", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad)
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(before)
      .mockResolvedValue(after);
    const { result } = renderHook(() => useBrowserLaunchpad(port, true, true, "s1"));
    await waitFor(() => expect(result.current.launchpad).toEqual(before));
    vi.useFakeTimers();
    act(() => result.current.start(script));
    expect(result.current.starting.has("web")).toBe(true);
    await act(async () => {
      for (const delay of START_RECHECK_DELAYS_MS.slice(0, 2))
        await vi.advanceTimersByTimeAsync(delay);
    });
    expect(port.startScript).toHaveBeenCalledWith("web");
    expect(result.current.launchpad).toEqual(after);
    expect(result.current.starting.has("web")).toBe(false);
    expect(port.launchpad).toHaveBeenCalledTimes(3);
  });

  it("stops asking after the bounded wait", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(before);
    const { result } = renderHook(() => useBrowserLaunchpad(port, true, true, "s1"));
    await waitFor(() => expect(result.current.launchpad).toEqual(before));
    vi.useFakeTimers();
    act(() => result.current.start(script));
    await act(async () => {
      for (const delay of START_RECHECK_DELAYS_MS) await vi.advanceTimersByTimeAsync(delay);
    });
    expect(result.current.starting.size).toBe(0);
    expect(port.launchpad).toHaveBeenCalledTimes(1 + START_RECHECK_DELAYS_MS.length);
  });

  it("shows the runtime's reason when the start fails", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(before);
    vi.mocked(port.startScript).mockResolvedValue({ ok: false, reason: "Blocked by sandbox" });
    const { result } = renderHook(() => useBrowserLaunchpad(port, true, true, "s1"));
    await waitFor(() => expect(result.current.launchpad).toEqual(before));
    act(() => result.current.start(script));
    await waitFor(() => expect(result.current.error).toBe("Blocked by sandbox"));
    expect(result.current.starting.size).toBe(0);
  });
});
