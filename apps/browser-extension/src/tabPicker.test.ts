import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ClientSession } from "./clientSession";
import { TabGroupManager } from "./tabGroupManager";
import { TabPicker } from "./tabPicker";
import { TabRegistry } from "./tabRegistry";
import { createChromeStub, createFakeChannel } from "./test/chromeStub";

function setup() {
  const world = createChromeStub();
  vi.stubGlobal("chrome", world.stub);
  const listeners = new ChromeListeners();
  const registry = new TabRegistry(listeners);
  const groups = new TabGroupManager(registry, listeners);
  const picker = new TabPicker(registry, groups);
  const client = (grouped = false) => {
    const fake = createFakeChannel();
    const session = new ClientSession(fake.channel, registry, {
      clientName: "Mokun",
      background: false,
      ...(grouped ? { tabGroup: {} } : {})
    });
    groups.register(session);
    return session;
  };
  return { ...world, registry, picker, client };
}

let world: ReturnType<typeof setup>;
beforeEach(() => {
  world = setup();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TabPicker candidates", () => {
  it("offers only free tabs that can be debugged", async () => {
    world.addTab(1);
    world.addTab(2, { url: "chrome://settings" });
    world.addTab(3, { url: "devtools://devtools/x" });
    world.registry.claim(world.addTab(4), world.client());
    world.addTab(5);
    await world.registry.reserve(5);
    const { tabs } = await world.picker.candidates();
    expect(tabs.map((tab) => tab.id)).toEqual([1]);
  });

  it("offers a group only when all its tabs are free", async () => {
    world.addGroup(20, { title: "Recipes", color: "blue" });
    world.addGroup(21);
    world.addTab(1, { groupId: 20 });
    world.addTab(2, { groupId: 20, url: "chrome://settings" });
    world.addTab(3, { groupId: 21 });
    world.registry.claim(world.addTab(4, { groupId: 21 }), world.client());
    const { groups } = await world.picker.candidates();
    expect(groups.map((group) => [group.id, group.title, group.color])).toEqual([
      [20, "Recipes", "blue"]
    ]);
    expect(groups[0]!.tabs.map((tab) => tab.id)).toEqual([1, 2]);
  });
});

describe("TabPicker selection", () => {
  it("claims the tabs of the picked group and gives it the client's colour", async () => {
    world.addGroup(20);
    world.addTab(1, { groupId: 20 });
    const session = world.client(true);
    await world.picker.apply({ groupId: 20 }, session, 50);
    expect(world.registry.tabIdsOf(session)).toEqual([1]);
    await vi.waitFor(() =>
      expect(world.stub.tabGroups.update).toHaveBeenCalledWith(20, { color: "orange" })
    );
  });

  it("refuses a group that is not free", async () => {
    await expect(world.picker.apply({ groupId: 99 }, world.client(), 50)).rejects.toMatchObject({
      key: "groupTaken"
    });
  });

  it("claims the checked tabs", async () => {
    world.addTab(1);
    world.addTab(2);
    const session = world.client();
    await world.picker.apply({ tabIds: [2] }, session, 50);
    expect(world.registry.tabIdsOf(session)).toEqual([2]);
  });

  it.each([{}, { tabIds: [] }])(
    "turns the connect page into the blank tab for %o",
    async (pick) => {
      world.addTab(50);
      const session = world.client();
      const tabs = await world.picker.apply(pick, session, 50);
      expect(tabs).toMatchObject([{ id: 50, url: "about:blank" }]);
      expect(world.registry.tabIdsOf(session)).toEqual([50]);
    }
  );
});
