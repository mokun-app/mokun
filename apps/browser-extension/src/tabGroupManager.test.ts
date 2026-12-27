import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ClientSession } from "./clientSession";
import { TabGroupManager } from "./tabGroupManager";
import { TabRegistry } from "./tabRegistry";
import { createChromeStub, createFakeChannel, tabGroup } from "./test/chromeStub";

const DRAG_ERROR = "Tabs cannot be edited right now (user may be dragging a tab).";
const STORAGE_KEY = "clientGroupIds";

function setup() {
  const world = createChromeStub();
  vi.stubGlobal("chrome", world.stub);
  const listeners = new ChromeListeners();
  const registry = new TabRegistry(listeners);
  const groups = new TabGroupManager(registry, listeners);
  listeners.setEnabled(true);
  const client = (grouped = true) => {
    const fake = createFakeChannel();
    const session = new ClientSession(fake.channel, registry, {
      clientName: "Mokun",
      background: false,
      ...(grouped ? { tabGroup: {} } : {})
    });
    groups.register(session);
    return { session, sent: fake.sent };
  };
  const claim = (id: number, session: ClientSession) => registry.claim(world.addTab(id), session);
  const groupOf = async (id: number) => (await world.stub.tabs.get(id)).groupId;
  const chromeGroups = world.groups;
  return { ...world, chromeGroups, registry, groups, client, claim, groupOf };
}

let world: ReturnType<typeof setup>;
// Lets the queued group changes and the handlers that wait for them finish.
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  world = setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TabGroupManager keeps owners and groups the same", () => {
  it("makes one group for two first tabs, in the window of the tab", async () => {
    const a = world.client();
    world.claim(1, a.session);
    world.claim(2, a.session);
    await settle();
    expect(await world.groupOf(1)).toBe(7);
    expect(await world.groupOf(2)).toBe(7);
    expect(world.stub.tabs.group.mock.calls[0]).toEqual([
      { tabIds: [1], createProperties: { windowId: 1 } }
    ]);
    expect(world.sessionStorage[STORAGE_KEY]).toEqual([7]);
  });

  it("transfers a tab that the user drags into the group of another client", async () => {
    const a = world.client();
    const b = world.client();
    world.claim(1, a.session);
    world.claim(2, b.session);
    await settle();
    world.moveToGroup(1, await world.groupOf(2));
    await settle();
    expect(world.registry.ownerOf(1)).toBe(b.session);
  });

  it("releases a tab that the user drags out of its client's group", async () => {
    const a = world.client();
    world.claim(1, a.session);
    await settle();
    world.moveToGroup(1, -1);
    await settle();
    expect(world.registry.isFree(1)).toBe(true);
  });

  it("keeps the tab of a client without grouping when it changes to a foreign group", async () => {
    const a = world.client(false);
    world.claim(1, a.session);
    world.addGroup(30);
    world.moveToGroup(1, 30);
    await settle();
    expect(world.registry.ownerOf(1)).toBe(a.session);
    expect(world.stub.tabs.group).not.toHaveBeenCalled();
  });

  it("moves a reserved connect page out of a client group", async () => {
    const a = world.client();
    world.claim(1, a.session);
    await settle();
    world.addTab(50);
    await world.registry.reserve(50);
    world.moveToGroup(50, 7);
    await settle();
    expect(await world.groupOf(50)).toBe(-1);
    expect(world.registry.isFree(50)).toBe(false);
  });

  it("keeps the owner when Chrome cannot group the tab of a popup window", async () => {
    const a = world.client();
    world.stub.tabs.group.mockRejectedValueOnce(new Error("Tabs can only be moved to normal"));
    world.claim(1, a.session);
    await settle();
    expect(world.registry.ownerOf(1)).toBe(a.session);
    expect(await world.groupOf(1)).toBe(-1);
  });
});

describe("TabGroupManager queue and drag retry", () => {
  it("tries a change again while the user drags a tab", async () => {
    world.addTab(1, { groupId: 30 });
    for (let attempt = 0; attempt < 4; attempt += 1)
      world.stub.tabs.ungroup.mockRejectedValueOnce(new Error(DRAG_ERROR));
    const done = world.groups.ungroup(1);
    await vi.advanceTimersByTimeAsync(1499);
    expect(world.stub.tabs.ungroup).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(world.stub.tabs.ungroup).toHaveBeenCalledTimes(5);
    expect(await world.groupOf(1)).toBe(-1);
  });

  it("gives up after 1.5 seconds and runs the next change", async () => {
    world.stub.tabs.ungroup.mockRejectedValue(new Error(DRAG_ERROR));
    const first = world.groups.ungroup(1);
    await vi.advanceTimersByTimeAsync(1500);
    await first;
    expect(world.stub.tabs.ungroup).toHaveBeenCalledTimes(5);
    const a = world.client();
    world.claim(2, a.session);
    await settle();
    expect(await world.groupOf(2)).toBe(7);
  });

  it("does not repeat a change that fails for another reason", async () => {
    world.stub.tabs.ungroup.mockRejectedValue(new Error("No tab with id: 9"));
    await world.groups.ungroup(9);
    expect(world.stub.tabs.ungroup).toHaveBeenCalledTimes(1);
  });
});

describe("TabGroupManager orphans", () => {
  it("greys the group of a client that left and offers it again", async () => {
    const a = world.client();
    world.claim(1, a.session);
    await settle();
    expect(await world.groups.unclaimedGroups()).toEqual([]);
    await world.groups.orphan(a.session);
    expect(world.chromeGroups.get(7)?.color).toBe("grey");
    expect((await world.groups.unclaimedGroups()).map((group) => group.id)).toEqual([7]);
    expect(world.sessionStorage[STORAGE_KEY]).toEqual([]);
  });

  it("forgets a group that Chrome removed and makes a new one for the next tab", async () => {
    const a = world.client();
    world.claim(1, a.session);
    await settle();
    world.events.groupRemoved.emit(tabGroup(7));
    world.claim(2, a.session);
    await settle();
    expect(await world.groupOf(2)).toBe(8);
    expect(world.sessionStorage[STORAGE_KEY]).toEqual([8]);
  });
});

describe("TabGroupManager after a new service worker", () => {
  it("greys the groups that the previous worker recorded, and ignores a gone one", async () => {
    const next = createChromeStub();
    next.addGroup(3, { color: "orange" });
    next.sessionStorage[STORAGE_KEY] = [3, 4];
    const update = next.stub.tabGroups.update.getMockImplementation()!;
    next.stub.tabGroups.update.mockImplementation(async (id, props) => {
      if (id === 4) throw new Error("No group with id: 4");
      return await update(id, props);
    });
    vi.stubGlobal("chrome", next.stub);
    const listeners = new ChromeListeners();
    await new TabGroupManager(new TabRegistry(listeners), listeners).ready;
    expect(next.groups.get(3)?.color).toBe("grey");
    expect(next.sessionStorage).not.toHaveProperty(STORAGE_KEY);
  });
});
