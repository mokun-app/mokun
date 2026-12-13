import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ClientSession } from "./clientSession";
import { UserError } from "./errors";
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
    return { session, sent: fake.sent };
  };
  return { ...chromeStub, registry, client };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TabRegistry owners", () => {
  let world: ReturnType<typeof setup>;
  beforeEach(() => {
    world = setup();
  });

  it("gives a claimed tab to one owner and announces it to that owner only", () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(1), a.session);
    expect(world.registry.ownerOf(1)).toBe(a.session);
    expect(a.sent).toEqual([{ method: "chrome.tabs.onCreated", params: [tab(1)] }]);
    expect(b.sent).toEqual([]);
  });

  it("refuses to claim a tab that another session owns", () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(1), a.session);
    expect(() => world.registry.claim(tab(1), b.session)).toThrow(UserError);
    expect(world.registry.ownerOf(1)).toBe(a.session);
  });

  it("keeps a reserved connect page free of owners", async () => {
    const a = world.client();
    await world.registry.reserve(2);
    expect(world.registry.isFree(2)).toBe(false);
    expect(() => world.registry.claim(tab(2), a.session)).toThrow(/connect page/);
    world.registry.unreserve(2);
    expect(world.registry.isFree(2)).toBe(true);
  });

  it("moves a tab on transfer: the old owner sees a detach, the new owner a new tab", async () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(3), a.session);
    await world.registry.transfer(tab(3), b.session);
    expect(world.registry.ownerOf(3)).toBe(b.session);
    expect(a.sent.at(-1)).toEqual({
      method: "chrome.debugger.onDetach",
      params: [{ tabId: 3 }, "target_closed"]
    });
    expect(b.sent).toEqual([{ method: "chrome.tabs.onCreated", params: [tab(3)] }]);
  });

  it("announces a tab with a non-debuggable URL only after it navigates", () => {
    const a = world.client();
    const settings = tab(4, { url: "chrome://settings" });
    world.registry.claim(settings, a.session);
    expect(a.sent).toEqual([]);
    const navigated = { ...settings, url: "https://example.invalid/4" };
    world.events.tabUpdated.emit(4, { url: navigated.url }, navigated);
    expect(a.sent).toEqual([{ method: "chrome.tabs.onCreated", params: [navigated] }]);
  });

  it("tells the owner when its tab closes and forgets the tab", () => {
    const a = world.client();
    world.registry.claim(tab(5), a.session);
    world.events.tabRemoved.emit(5, { windowId: 1, isWindowClosing: false });
    expect(a.sent.at(-1)?.method).toBe("chrome.tabs.onRemoved");
    expect(world.registry.ownerOf(5)).toBeUndefined();
  });

  it("gives a popup to the owner of its opener", () => {
    const a = world.client();
    const b = world.client();
    world.registry.claim(tab(6), a.session);
    world.events.tabCreated.emit(tab(7, { openerTabId: 6 }));
    expect(world.registry.ownerOf(7)).toBe(a.session);
    expect(b.sent).toEqual([]);
  });

  it("releases every tab of a session", async () => {
    const a = world.client();
    world.registry.claim(tab(8), a.session);
    world.registry.claim(tab(9), a.session);
    await world.registry.releaseAll(a.session);
    expect(world.registry.tabIdsOf(a.session)).toEqual([]);
    expect(world.registry.isFree(8)).toBe(true);
  });
});
