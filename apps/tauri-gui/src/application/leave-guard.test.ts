import { afterEach, describe, expect, it, vi } from "vitest";
import { QUIT_FLUSH_MS, createLeaveGuardRegistry, shellLeavesAgents } from "./leave-guard.js";

const place = (surface: "chat" | "code", chatProjectRoot: string | null) =>
  ({ surface, designTab: "design", chatDestination: null, chatProjectRoot }) as never;

describe("shellLeavesAgents", () => {
  it("is true for another tab or project, whatever page is in front (an editor may be parked)", () => {
    expect(shellLeavesAgents(place("chat", "/a"), place("code", "/a"))).toBe(true);
    expect(shellLeavesAgents(place("chat", "/a"), place("chat", "/b"))).toBe(true);
  });

  it("is false while the tab and project stay", () => {
    expect(shellLeavesAgents(place("chat", "/a"), place("chat", "/a"))).toBe(false);
  });
});

describe("createLeaveGuardRegistry", () => {
  const chat = { surface: "chat", chatProjectRoot: "/a" };
  const code = { ...chat, surface: "code" };

  it("is dirty while any registered probe says so", () => {
    const registry = createLeaveGuardRegistry();
    let dirty = false;
    const stop = registry.guard.register(() => dirty);
    expect(registry.dirty()).toBe(false);
    dirty = true;
    expect(registry.dirty()).toBe(true);
    stop();
    expect(registry.dirty()).toBe(false);
  });

  it("blocks only the moves its scope leaves", () => {
    const registry = createLeaveGuardRegistry();
    const discard = () => {};
    registry.guard.register(() => true, { scope: "agents", discard });
    expect(registry.blocking(chat as never, code as never)?.discard).toBe(discard);
    expect(
      registry.blocking(chat as never, { ...chat, chatProjectRoot: "/b" } as never)?.scope
    ).toBe("agents");
    expect(registry.blocking(chat as never, { ...chat, browserOpen: true } as never)).toBeNull();
  });

  it("does not block a clean page", () => {
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => false, { scope: "agents" });
    expect(registry.blocking(chat as never, code as never)).toBeNull();
  });
});

describe("workspace-editor probes", () => {
  it("never block a navigation, but name their files for the quit question and announce changes", () => {
    const registry = createLeaveGuardRegistry();
    let files = ["a.ts"];
    const seen: number[] = [];
    registry.subscribe(() => seen.push(registry.unsavedNames().length));
    const unregister = registry.guard.register(() => files.length > 0, {
      scope: "workspace-editor",
      unsavedNames: () => files
    });
    expect(registry.dirty()).toBe(true);
    expect(registry.blocking(place("chat", "/a"), place("code", "/b"))).toBeNull();
    expect(registry.unsavedNames()).toEqual(["a.ts"]);
    files = [];
    registry.guard.changed();
    unregister();
    expect(registry.unsavedNames()).toEqual([]);
    expect(seen).toEqual([1, 0, 0]);
  });

  it("leave a probe without names out of the quit question", () => {
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => true);
    expect(registry.unsavedNames()).toEqual([]);
  });
});

describe("flushing pending writers", () => {
  afterEach(() => vi.useRealTimers());

  it("writes only dirty probes that can, and never blocks a navigation", async () => {
    const registry = createLeaveGuardRegistry();
    const dirty = vi.fn(async () => undefined);
    const clean = vi.fn(async () => undefined);
    registry.guard.register(() => true, { scope: "design-edit", flush: dirty });
    registry.guard.register(() => false, { scope: "design-edit", flush: clean });
    registry.guard.register(() => true, { scope: "workspace-editor" });
    expect(registry.flushable()).toBe(true);
    expect(registry.blocking(place("chat", null), place("code", null))).toBeNull();
    await registry.flushPending();
    expect(dirty).toHaveBeenCalledOnce();
    expect(clean).not.toHaveBeenCalled();
  });

  it("lets go after the bound when a write hangs", async () => {
    vi.useFakeTimers();
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => true, {
      scope: "design-edit",
      flush: () => new Promise(() => {})
    });
    let settled = false;
    void registry.flushPending().then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(QUIT_FLUSH_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });
});
