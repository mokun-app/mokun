import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ClientSession } from "./clientSession";
import { TabRegistry } from "./tabRegistry";
import { createChromeStub, createFakeChannel, tab } from "./test/chromeStub";

function setup() {
  const chromeStub = createChromeStub();
  vi.stubGlobal("chrome", chromeStub.stub);
  const listeners = new ChromeListeners();
  const registry = new TabRegistry(listeners);
  listeners.setEnabled(true);
  const client = () => {
    const fake = createFakeChannel();
    const session = new ClientSession(fake.channel, registry, {
      clientName: "Mokun",
      background: false
    });
    const command = (method: string, ...params: unknown[]) =>
      fake.channel.onCommand!(method, params);
    return { session, sent: fake.sent, command };
  };
  return { ...chromeStub, registry, client };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ClientSession owner checks", () => {
  let world: ReturnType<typeof setup>;
  beforeEach(() => {
    world = setup();
  });

  it("answers a command for a foreign or unknown tab with the same error", async () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(1), a.session);
    await expect(b.command("chrome.debugger.attach", { tabId: 1 }, "1.3")).rejects.toThrow(
      "Tab 1 is not owned by this client"
    );
    await expect(b.command("chrome.debugger.attach", { tabId: 999 }, "1.3")).rejects.toThrow(
      "Tab 999 is not owned by this client"
    );
    expect(world.stub.debugger.attach).not.toHaveBeenCalled();
  });

  it("accepts only a bare tab id as target", async () => {
    const a = world.client();
    world.registry.claim(tab(1), a.session);
    await expect(
      a.command("chrome.debugger.attach", { tabId: 1, targetId: "x" }, "1.3")
    ).rejects.toThrow(/not owned/);
    await expect(
      a.command("chrome.debugger.attach", { tabId: 1, extensionId: "x" }, "1.3")
    ).rejects.toThrow(/not owned/);
  });

  it("attaches and sends CDP commands to an owned tab", async () => {
    const a = world.client();
    world.registry.claim(tab(1), a.session);
    await a.command("chrome.debugger.attach", { tabId: 1 }, "1.3");
    await a.command("chrome.debugger.sendCommand", { tabId: 1 }, "Page.navigate", { url: "x" });
    expect(world.attached.has(1)).toBe(true);
    expect(world.commands).toEqual([{ tabId: 1, method: "Page.navigate" }]);
  });

  it("refuses CDP methods that change the state of the browser, even on an owned tab", async () => {
    const a = world.client();
    world.registry.claim(tab(1), a.session);
    await expect(
      a.command("chrome.debugger.sendCommand", { tabId: 1 }, "Storage.setCookies", {})
    ).rejects.toThrow(/not allowed/);
    expect(world.commands).toEqual([]);
  });

  it("sends CDP events of a tab only to its owner, once attached", async () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(1), a.session);
    await a.command("chrome.debugger.attach", { tabId: 1 }, "1.3");
    world.events.debuggerEvent.emit({ tabId: 1 }, "Page.loadEventFired", {});
    expect(a.sent.at(-1)?.method).toBe("chrome.debugger.onEvent");
    expect(b.sent).toEqual([]);
  });

  it("owns the tab it creates and answers with the tab instead of an event", async () => {
    const a = world.client();
    const created = (await a.command("chrome.tabs.create", {
      url: "https://example.invalid/new"
    })) as chrome.tabs.Tab;
    expect(world.registry.ownerOf(created.id!)).toBe(a.session);
    expect(a.sent.filter((e) => e.method === "chrome.tabs.onCreated")).toEqual([]);
  });

  it("closes only tabs that the session owns", async () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(1), a.session);
    world.registry.claim(tab(2), b.session);
    await expect(a.command("chrome.tabs.remove", [1, 2])).rejects.toThrow(
      "Tab 2 is not owned by this client"
    );
    expect(world.stub.tabs.remove).not.toHaveBeenCalled();
    await a.command("chrome.tabs.remove", 1);
    expect(world.stub.tabs.remove).toHaveBeenCalledWith([1]);
  });

  it("rejects unknown methods", async () => {
    const a = world.client();
    await expect(a.command("chrome.cookies.getAll", {})).rejects.toThrow(/Unknown method/);
  });
});
