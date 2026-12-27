import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detachDebuggersOfPreviousServiceWorker, OwnedTab } from "./ownedTab";
import { createChromeStub, tab } from "./test/chromeStub";

import type { ClientSession } from "./clientSession";

function setup() {
  const world = createChromeStub();
  vi.stubGlobal("chrome", world.stub);
  const session = {
    tabClaimed: vi.fn(),
    debuggerDetached: vi.fn(),
    cdpEvent: vi.fn()
  };
  const own = (id: number, extra: Partial<chrome.tabs.Tab> = {}, announce = true) =>
    new OwnedTab(world.addTab(id, extra), session as unknown as ClientSession, announce);
  return { ...world, session, own };
}

let world: ReturnType<typeof setup>;
beforeEach(() => {
  vi.useFakeTimers();
  world = setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("OwnedTab announcement", () => {
  it("announces a new tab once, and not one the client created itself", () => {
    world.own(1);
    world.own(2, {}, false);
    expect(world.session.tabClaimed.mock.calls.map(([t]) => t.id)).toEqual([1]);
  });

  it("waits for a URL that can be debugged", () => {
    const owned = world.own(1, { url: "edge://newtab" });
    expect(world.session.tabClaimed).not.toHaveBeenCalled();
    owned.didNavigate(tab(1));
    owned.didNavigate(tab(1));
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(1);
  });

  it("announces again 150 ms after target_closed, at most once in 3 seconds", async () => {
    const owned = world.own(1);
    owned.didDetachDebugger("target_closed");
    await vi.advanceTimersByTimeAsync(149);
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(2);

    owned.didDetachDebugger("target_closed");
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2000);
    owned.didDetachDebugger("target_closed");
    await vi.advanceTimersByTimeAsync(150);
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(3);
  });

  it("does not announce again for another reason, a gone tab or a released tab", async () => {
    world.own(1).didDetachDebugger("canceled_by_user");
    const gone = world.own(2);
    gone.didDetachDebugger("target_closed");
    await world.stub.tabs.remove(2);
    const released = world.own(3);
    released.didDetachDebugger("target_closed");
    await released.dispose();
    await vi.advanceTimersByTimeAsync(150);
    expect(world.session.tabClaimed).toHaveBeenCalledTimes(3);
  });
});

describe("OwnedTab debugger and badge", () => {
  it("shows the badge while attached and clears it on detach", async () => {
    const owned = world.own(1);
    await owned.attach("1.3");
    expect(world.stub.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 1, text: "✓" });
    expect(world.stub.action.setTitle).toHaveBeenLastCalledWith({
      tabId: 1,
      title: "badgeConnected"
    });
    await owned.detach();
    expect(world.stub.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 1, text: "" });
    expect(world.attached.has(1)).toBe(false);
  });

  it("forwards CDP events only while attached, and restores the badge on navigation", async () => {
    const owned = world.own(1);
    owned.didReceiveDebuggerEvent({ tabId: 1 }, "Page.loadEventFired");
    expect(world.session.cdpEvent).not.toHaveBeenCalled();
    await owned.attach("1.3");
    owned.didReceiveDebuggerEvent({ tabId: 1 }, "Page.loadEventFired");
    expect(world.session.cdpEvent).toHaveBeenCalledTimes(1);
    world.stub.action.setBadgeText.mockClear();
    owned.didNavigate(tab(1));
    expect(world.stub.action.setBadgeText).toHaveBeenCalledWith({ tabId: 1, text: "✓" });
  });

  it("sends a command to the tab, or to a child session of it", async () => {
    const owned = world.own(1);
    await owned.sendCommand(undefined, "Page.navigate");
    await owned.sendCommand("child", "Runtime.evaluate", { expression: "1" });
    expect(world.stub.debugger.sendCommand.mock.calls.map(([target]) => target)).toEqual([
      { tabId: 1 },
      { tabId: 1, sessionId: "child" }
    ]);
  });

  it("detaches on dispose only when it is attached", async () => {
    const idle = world.own(1);
    await idle.dispose();
    expect(world.stub.debugger.detach).not.toHaveBeenCalled();
    const busy = world.own(2);
    await busy.attach("1.3");
    await busy.dispose();
    expect(world.attached.has(2)).toBe(false);
    expect(world.stub.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 2, text: "" });
  });

  it("detaches at once when it is released while it attaches", async () => {
    const owned = world.own(1);
    const attaching = owned.attach("1.3");
    await owned.dispose();
    await attaching;
    expect(world.attached.has(1)).toBe(false);
    expect(world.stub.action.setBadgeText).not.toHaveBeenCalledWith({ tabId: 1, text: "✓" });
  });

  it("detaches what a previous service worker left, not the debugger of another tool", async () => {
    world.stub.debugger.getTargets.mockResolvedValue([
      { tabId: 1, attached: true },
      { tabId: 2, attached: true },
      { tabId: 3, attached: false },
      { attached: true }
    ] as never);
    world.stub.debugger.detach.mockImplementation(async ({ tabId }) => {
      if (tabId === 2) throw new Error("Debugger is not attached to the tab");
      return undefined;
    });
    await detachDebuggersOfPreviousServiceWorker();
    expect(world.stub.debugger.detach.mock.calls.map(([t]) => t.tabId)).toEqual([1, 2]);
    expect(world.stub.action.setBadgeText.mock.calls).toEqual([[{ tabId: 1, text: "" }]]);
  });
});
