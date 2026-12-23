import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ConnectionBroker } from "./connectionBroker";
import { UserError } from "./errors";
import { TabGroupManager } from "./tabGroupManager";
import { TabPicker } from "./tabPicker";
import { TabRegistry } from "./tabRegistry";
import { createChromeStub, createFakeChannel } from "./test/chromeStub";

import type { SessionOptions } from "./types";

const openChannel = vi.hoisted(() => vi.fn());
vi.mock("./channel", () => ({ Channel: { open: openChannel } }));

const RELAY_URL = "ws://127.0.0.1:4001/relay-path";
const CONNECT_TAB = 50;

function setup() {
  const chromeStub = createChromeStub();
  chromeStub.addTab(CONNECT_TAB);
  vi.stubGlobal("chrome", chromeStub.stub);
  const listeners = new ChromeListeners();
  const registry = new TabRegistry(listeners);
  const groups = new TabGroupManager(registry, listeners);
  const picker = new TabPicker(registry, groups);
  const broker = new ConnectionBroker(registry, groups, picker, listeners);
  const fake = createFakeChannel();
  openChannel.mockResolvedValue(fake.channel);
  const connect = async (options: Partial<SessionOptions>) => {
    await broker.request(CONNECT_TAB, RELAY_URL);
    await broker.connect(CONNECT_TAB, { clientName: "Mokun", background: false, ...options }, {});
  };
  return { ...chromeStub, broker, registry, channel: fake.channel, sent: fake.sent, connect };
}

afterEach(() => {
  vi.unstubAllGlobals();
  openChannel.mockReset();
});

describe("ConnectionBroker pairing", () => {
  let world: ReturnType<typeof setup>;
  beforeEach(() => {
    world = setup();
  });

  it("sends the auth token on the channel right after it opens when the box was ticked", async () => {
    await world.connect({ pairToken: "token-for-tests" });
    expect(openChannel).toHaveBeenCalledWith(RELAY_URL);
    expect(world.sent.find((event) => event.method === "mokun.paired")).toEqual({
      method: "mokun.paired",
      params: { token: "token-for-tests" }
    });
    expect(world.sent.map((event) => event.method)).toEqual([
      "chrome.tabs.onCreated",
      "mokun.paired",
      "extension.initialized"
    ]);
  });

  it("sends no pairing message when the box was not ticked", async () => {
    await world.connect({});
    expect(world.sent.map((event) => event.method)).toEqual([
      "chrome.tabs.onCreated",
      "extension.initialized"
    ]);
  });

  it("sends no pairing message when the session fails to start", async () => {
    await expect(
      world.connect({ pairToken: "token-for-tests", tabGroup: { color: "brown" } })
    ).rejects.toMatchObject({ key: "unsupportedColor" });
    expect(world.sent.some((event) => event.method === "mokun.paired")).toBe(false);
  });

  it("sends no pairing message when the selection cannot be applied", async () => {
    await world.broker.request(CONNECT_TAB, RELAY_URL);
    await expect(
      world.broker.connect(
        CONNECT_TAB,
        { clientName: "Mokun", background: false, pairToken: "token-for-tests" },
        { groupId: 404 }
      )
    ).rejects.toMatchObject({ key: "groupTaken" });
    expect(world.sent.some((event) => event.method === "mokun.paired")).toBe(false);
  });

  it.each([
    "ws://192.168.1.5:4001/x",
    "ws://localhost:4001/x",
    "http://127.0.0.1:4001/x",
    "nonsense"
  ])("refuses the relay address %s before it opens a WebSocket", async (address) => {
    await expect(world.broker.request(CONNECT_TAB, address)).rejects.toBeInstanceOf(UserError);
    expect(openChannel).not.toHaveBeenCalled();
  });

  it("refuses a connect for a page that has no pending request", async () => {
    await expect(
      world.broker.connect(99, { clientName: "Mokun", background: false }, {})
    ).rejects.toSatisfy((error) => error instanceof UserError && error.key === "requestClosed");
  });

  it("groups the tabs of the session as Mokun in orange when the client gives no title or color", async () => {
    await world.connect({ tabGroup: {} });
    await vi.waitFor(() =>
      expect(world.stub.tabGroups.update).toHaveBeenCalledWith(7, {
        color: "orange",
        title: "Mokun"
      })
    );
  });

  it("keeps the title and color that the client gives", async () => {
    await world.connect({ tabGroup: { title: "Research", color: "blue" } });
    await vi.waitFor(() =>
      expect(world.stub.tabGroups.update).toHaveBeenCalledWith(7, {
        color: "blue",
        title: "Research"
      })
    );
  });

  it("lists the session with its tabs, and drops it when it closes", async () => {
    await world.connect({});
    expect(world.broker.status()).toEqual([{ id: 1, clientName: "Mokun", tabIds: [CONNECT_TAB] }]);
    world.broker.disconnect(1);
    expect(world.broker.status()).toEqual([]);
  });

  it("leaves the tabs free when the connection drops while they are being picked", async () => {
    world.addTab(3);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const get = world.stub.tabs.get.getMockImplementation()!;
    world.stub.tabs.get.mockImplementationOnce(async (id: number) => {
      await held;
      return await get(id);
    });
    await world.broker.request(CONNECT_TAB, RELAY_URL);
    const connecting = world.broker.connect(
      CONNECT_TAB,
      { clientName: "Mokun", background: false },
      { tabIds: [3] }
    );
    await vi.waitFor(() => expect(world.stub.tabs.get).toHaveBeenCalledWith(3));
    world.channel.close("relay gone");
    release();

    await expect(connecting).rejects.toMatchObject({ key: "requestClosed" });
    expect(world.registry.isFree(3)).toBe(true);
    expect(world.broker.status()).toEqual([]);
  });
});
