import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chatWantsFromStored,
  createSerialRunner,
  KEEP_ALIVE_SLOTS,
  syncKeepAlive
} from "./use-code-keep-alive.js";

const recents = [
  { id: "a", name: "a", displayPath: "/work/a", lastOpened: 10 },
  { id: "b", name: "b", displayPath: "/work/b", lastOpened: 30 },
  { id: "c", name: "c", displayPath: "/work/c", lastOpened: 20 }
];

const ports = (overrides: Record<string, unknown> = {}) => ({
  recents: async () => recents,
  foreground: "",
  chat: false,
  ...overrides
});

describe("syncKeepAlive", () => {
  it("hands the shell exactly the runtime's plan and reports its outcome", async () => {
    const scheduled = vi.fn().mockResolvedValue({
      ok: true,
      value: { keep: ["/work/b", "/work/a"], dropped: ["/work/c"] }
    });
    const keep = vi.fn().mockResolvedValue({ running: ["b"], failed: [] });
    const state = await syncKeepAlive(ports({ scheduled, keep }) as never);
    expect(scheduled).toHaveBeenCalledWith(["/work/a", "/work/b", "/work/c"], KEEP_ALIVE_SLOTS);
    expect(keep).toHaveBeenCalledWith(["b", "a"], false);
    expect(state).toEqual({ active: true, skipped: 1, failed: 0, chatRunning: false });
  });

  it("offers no slot to the workspace in front and passes the chat space on", async () => {
    const scheduled = vi.fn().mockResolvedValue({ ok: true, value: { keep: [], dropped: [] } });
    const keep = vi.fn().mockResolvedValue({ running: ["chat-space"], failed: [] });
    const state = await syncKeepAlive(
      ports({ scheduled, keep, foreground: "/work/b", chat: true }) as never
    );
    expect(scheduled).toHaveBeenCalledWith(["/work/a", "/work/c"], KEEP_ALIVE_SLOTS);
    expect(keep).toHaveBeenCalledWith([], true);
    expect(state?.chatRunning).toBe(true);
  });

  it("leaves everything as it is when the server cannot say", async () => {
    const keep = vi.fn();
    const state = await syncKeepAlive(
      ports({
        scheduled: vi.fn().mockResolvedValue({ ok: false, error: "no route" }),
        keep
      }) as never
    );
    expect(state).toBeNull();
    expect(keep).not.toHaveBeenCalled();
  });

  it("stops every background runtime when the plan keeps none", async () => {
    const keep = vi.fn().mockResolvedValue({ running: [], failed: [] });
    const state = await syncKeepAlive(
      ports({
        scheduled: vi.fn().mockResolvedValue({ ok: true, value: { keep: [], dropped: [] } }),
        keep
      }) as never
    );
    expect(keep).toHaveBeenCalledWith([], false);
    expect(state).toEqual({ active: false, skipped: 0, failed: 0, chatRunning: false });
  });

  it("counts the workspaces the shell gave up on", async () => {
    const state = await syncKeepAlive(
      ports({
        scheduled: vi
          .fn()
          .mockResolvedValue({ ok: true, value: { keep: ["/work/a"], dropped: [] } }),
        keep: vi.fn().mockResolvedValue({ running: [], failed: ["a"] })
      }) as never
    );
    expect(state).toEqual({ active: false, skipped: 0, failed: 1, chatRunning: false });
  });

  it("does not touch the shell when the recents cannot be read", async () => {
    const keep = vi.fn();
    await expect(
      syncKeepAlive(
        ports({
          scheduled: vi.fn(),
          recents: () => Promise.reject(new Error("store busy")),
          keep
        }) as never
      )
    ).rejects.toThrow("store busy");
    expect(keep).not.toHaveBeenCalled();
  });
});

describe("createSerialRunner", () => {
  afterEach(() => vi.useRealTimers());

  it("collapses a burst into one pass and never overlaps passes (latest wins)", async () => {
    vi.useFakeTimers();
    let active = 0;
    let overlap = false;
    const finish: Array<() => void> = [];
    const task = vi.fn(async () => {
      active += 1;
      overlap ||= active > 1;
      await new Promise<void>((resolve) => finish.push(resolve));
      active -= 1;
    });
    const runner = createSerialRunner(task, 100);
    runner.request();
    runner.request();
    runner.request();
    await vi.advanceTimersByTimeAsync(100);
    expect(task).toHaveBeenCalledTimes(1);
    // Asked again while the first pass is still running: one more pass follows it, not two.
    runner.request();
    await vi.advanceTimersByTimeAsync(100);
    runner.request();
    await vi.advanceTimersByTimeAsync(100);
    expect(task).toHaveBeenCalledTimes(1);
    finish.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    finish.shift()?.();
    await vi.advanceTimersByTimeAsync(1000);
    expect(task).toHaveBeenCalledTimes(2);
    expect(overlap).toBe(false);
  });

  it("survives a failing pass and stops after dispose", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const task = vi.fn().mockRejectedValue(new Error("boom"));
    const runner = createSerialRunner(task, 10);
    runner.request();
    await vi.advanceTimersByTimeAsync(10);
    runner.request();
    await vi.advanceTimersByTimeAsync(10);
    expect(task).toHaveBeenCalledTimes(2);
    runner.request();
    runner.dispose();
    await vi.advanceTimersByTimeAsync(100);
    expect(task).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("chatWantsFromStored", () => {
  it("tells never-seen from seen, so a first launch in a code project asks once", () => {
    expect(chatWantsFromStored(null)).toBeNull();
    expect(chatWantsFromStored(undefined)).toBeNull();
    expect(chatWantsFromStored("1")).toBe(true);
    expect(chatWantsFromStored("0")).toBe(false);
    expect(chatWantsFromStored("junk")).toBeNull();
  });
});
