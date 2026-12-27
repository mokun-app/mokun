// contracts/browser-extension.json is the wire to apps/browser-extension, which
// asserts the same file from its side.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TAB_GROUP } from "./extension-connect.js";
import { FakeExtension, FakePlaywright } from "./extension-fixture.js";
import { MOKUN_DEV_EXTENSION_ID } from "./extension-profiles.js";
import { holdTabGroupName } from "./extension-tab-group.js";
import {
  CONNECT_PARAMS,
  PAIRED_METHOD,
  parseExtensionEvent,
  USER_DISCONNECTED,
  VERSION,
  type ExtensionCommands,
  type ExtensionEvents
} from "./extension-protocol.js";
import { ExtensionRelay, tokenProof } from "./extension-relay.js";

const CONTRACT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../../contracts/browser-extension.json"
);
const contract = JSON.parse(readFileSync(CONTRACT_PATH, "utf8")) as {
  protocolVersion: number;
  connectPage: { path: string; params: Record<string, string> };
  commands: string[];
  events: string[];
  pairing: { event: string; param: string; order: string[] };
  tabGroup: { defaultTitle: string; defaultColor: string; numberedTitles: string[] };
  closeReasons: { userDisconnected: string };
  refusedCdpMethods: string[];
  relayAnsweredCdpMethods: string[];
  tokenProofVector: { token: string; relayUrl: string; proof: string };
};

// The compiler holds these to the wire types; the tests hold them to the contract.
const COMMANDS: Record<keyof ExtensionCommands, true> = {
  "chrome.debugger.attach": true,
  "chrome.debugger.detach": true,
  "chrome.debugger.sendCommand": true,
  "chrome.tabs.create": true,
  "chrome.tabs.remove": true
};
const TAB = { id: 7, index: 0, windowId: 1, active: true, pinned: false };
const EVENTS: { [M in keyof ExtensionEvents]: unknown[] } = {
  "chrome.debugger.onEvent": [{ tabId: 7 }, "Page.loadEventFired"],
  "chrome.debugger.onDetach": [{ tabId: 7 }, "target_closed"],
  "chrome.tabs.onCreated": [TAB],
  "chrome.tabs.onRemoved": [7, { windowId: 1, isWindowClosing: false }],
  "extension.initialized": []
};

const relays: ExtensionRelay[] = [];

async function startRelay(onPaired = vi.fn()): Promise<ExtensionRelay> {
  const relay = new ExtensionRelay({
    clientName: "Mokun",
    tabGroup: { title: "Research", color: "blue" },
    background: true,
    trustedExtensionIds: [MOKUN_DEV_EXTENSION_ID],
    onPaired
  });
  relays.push(relay);
  await relay.start();
  return relay;
}

afterEach(() => {
  for (const relay of relays.splice(0)) relay.stop();
});

describe("browser extension contract: names and values", () => {
  it("pins the protocol version, the close reason and the pairing message", () => {
    expect(VERSION).toBe(contract.protocolVersion);
    expect(USER_DISCONNECTED).toBe(contract.closeReasons.userDisconnected);
    expect(PAIRED_METHOD).toBe(contract.pairing.event);
  });

  it("pins the commands and the events of the wire", () => {
    expect(Object.keys(COMMANDS).sort()).toEqual([...contract.commands].sort());
    expect(Object.keys(EVENTS).sort()).toEqual([...contract.events].sort());
    for (const method of contract.events) {
      const params = EVENTS[method as keyof ExtensionEvents];
      expect(parseExtensionEvent({ method, params }), method).toMatchObject({ method });
    }
  });

  it("starts a tab group with the default title and colour", () => {
    expect(TAB_GROUP).toEqual({
      title: contract.tabGroup.defaultTitle,
      color: contract.tabGroup.defaultColor
    });
  });

  it("numbers simultaneous tab groups as the contract shows, reusing a freed name", () => {
    const { defaultTitle, numberedTitles } = contract.tabGroup;
    const held = numberedTitles.map(() => holdTabGroupName(defaultTitle));
    try {
      expect(held.map((group) => group.name)).toEqual(numberedTitles);
      held[1]!.release();
      held[1] = holdTabGroupName(defaultTitle);
      expect(held[1].name).toBe(numberedTitles[1]);
    } finally {
      for (const group of held) group.release();
    }
  });

  it("computes the token proof of the vector", () => {
    const { token, relayUrl, proof } = contract.tokenProofVector;
    expect(tokenProof(token, relayUrl)).toBe(proof);
  });
});

describe("browser extension contract: the relay", () => {
  it("writes the connect page parameters under the contract's names", async () => {
    expect(CONNECT_PARAMS).toEqual(contract.connectPage.params);
    const relay = await startRelay();
    const url = new URL(relay.connectPageUrl(MOKUN_DEV_EXTENSION_ID, "invented-token"));
    expect(url.pathname).toBe(`/${contract.connectPage.path}`);
    const { tabGroup: ungrouped, ...written } = contract.connectPage.params;
    expect([...url.searchParams.keys()].sort()).toEqual(Object.values(written).sort());
    expect(url.searchParams.has(ungrouped!)).toBe(false);
  });

  it("takes the pairing message at its place between the tab events and the handshake", async () => {
    const onPaired = vi.fn();
    const relay = await startRelay(onPaired);
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    const payloads: Record<string, unknown> = {
      "chrome.tabs.onCreated": [TAB],
      [contract.pairing.event]: { [contract.pairing.param]: "invented-token" },
      "extension.initialized": []
    };
    for (const method of contract.pairing.order) extension.event(method, payloads[method]);
    await relay.ready;
    expect(onPaired).toHaveBeenCalledWith("invented-token");
  });

  it("answers the refused CDP methods it names itself, without forwarding them", async () => {
    const relay = await startRelay();
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    extension.handshake([]);
    await relay.ready;
    const playwright = await new FakePlaywright().connect(relay.cdpEndpoint());
    for (const method of contract.relayAnsweredCdpMethods) {
      expect(contract.refusedCdpMethods).toContain(method);
      await playwright.call(method, {});
    }
    const forwarded = extension.commands.filter((c) => c.method === "chrome.debugger.sendCommand");
    expect(forwarded).toEqual([]);
  });
});
