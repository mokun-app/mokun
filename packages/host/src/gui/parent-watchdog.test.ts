import { describe, expect, it, vi } from "vitest";
import { isOrphaned, parseParentPidEnv, startParentDeathWatchdog } from "./parent-watchdog.js";

describe("parseParentPidEnv", () => {
  it("parses a valid pid", () => {
    expect(parseParentPidEnv("4321")).toBe(4321);
  });

  it("rejects pid 1, zero, negatives and garbage", () => {
    expect(parseParentPidEnv("1")).toBeUndefined();
    expect(parseParentPidEnv("0")).toBeUndefined();
    expect(parseParentPidEnv("-5")).toBeUndefined();
    expect(parseParentPidEnv("nope")).toBeUndefined();
    expect(parseParentPidEnv(undefined)).toBeUndefined();
  });
});

describe("isOrphaned", () => {
  it("is orphaned when reparented to launchd/init (ppid === 1)", () => {
    expect(isOrphaned(1)).toBe(true);
    expect(isOrphaned(1, 9999)).toBe(true);
  });

  it("is not orphaned when ppid is a live parent and no tracked pid", () => {
    expect(isOrphaned(process.ppid)).toBe(false);
  });

  it("is not orphaned when ppid still matches tracked parent even if kill(0) fails", () => {
    const tracked = 42_424;
    expect(isOrphaned(tracked, tracked)).toBe(false);
  });

  it("is orphaned when the tracked parent pid is dead", () => {
    // pid that is virtually guaranteed not to exist
    const deadPid = 2_147_483_600;
    expect(isOrphaned(process.ppid, deadPid)).toBe(true);
  });

  it("is not orphaned when the tracked parent pid is alive (our own pid)", () => {
    expect(isOrphaned(process.ppid, process.pid)).toBe(false);
  });
});

describe("startParentDeathWatchdog", () => {
  it("fires immediately when already reparented to launchd", () => {
    vi.useFakeTimers();
    const onDeath = vi.fn();
    const stop = startParentDeathWatchdog(onDeath, {
      getPpid: () => 1,
      intervalMs: 60_000
    });
    expect(onDeath).toHaveBeenCalledTimes(1);
    stop();
    vi.useRealTimers();
  });

  it("fires once when orphaned and stops polling", async () => {
    vi.useFakeTimers();
    const onDeath = vi.fn();
    const deadPid = 2_147_483_600;
    const stop = startParentDeathWatchdog(onDeath, {
      parentPid: deadPid,
      intervalMs: 250
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(onDeath).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onDeath).toHaveBeenCalledTimes(1);
    stop();
    vi.useRealTimers();
  });

  it("does not fire while the parent is alive, and disposer is clean", async () => {
    vi.useFakeTimers();
    const onDeath = vi.fn();
    const stop = startParentDeathWatchdog(onDeath, {
      parentPid: process.pid,
      intervalMs: 250
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onDeath).not.toHaveBeenCalled();
    stop();
    vi.useRealTimers();
  });
});

describe("isOrphaned on Windows", () => {
  const dead = () => false;

  it("sees a dead parent that ppid still names", () => {
    expect(isOrphaned(4242, 4242, { platform: "win32", isAlive: dead })).toBe(true);
    expect(isOrphaned(4242, 4242, { platform: "win32", isAlive: () => true })).toBe(false);
  });

  it("keeps trusting the parent link on POSIX", () => {
    expect(isOrphaned(4242, 4242, { platform: "darwin", isAlive: dead })).toBe(false);
  });

  it("fires from the watchdog once the tracked parent is gone", async () => {
    vi.useFakeTimers();
    let alive = true;
    const onDeath = vi.fn();
    const stop = startParentDeathWatchdog(onDeath, {
      parentPid: 4242,
      getPpid: () => 4242,
      intervalMs: 250,
      probes: { platform: "win32", isAlive: () => alive }
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(onDeath).not.toHaveBeenCalled();
    alive = false;
    await vi.advanceTimersByTimeAsync(250);
    expect(onDeath).toHaveBeenCalledTimes(1);
    stop();
    vi.useRealTimers();
  });
});
