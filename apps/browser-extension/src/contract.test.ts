import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChromeListeners } from "./chromeListeners";
import { ClientSession } from "./clientSession";
import { ConnectionBroker } from "./connectionBroker";
import { USER_ERROR_MESSAGES } from "./errors";
import { TabGroupManager } from "./tabGroupManager";
import { TabPicker } from "./tabPicker";
import { TabRegistry } from "./tabRegistry";
import { createChromeStub, createFakeChannel, tab } from "./test/chromeStub";
import { contract } from "./test/contract";
import { stringsIn } from "./test/sourceStrings";
import {
  parseConnectRequest,
  SUPPORTED_PROTOCOL_VERSION,
  TOKEN_PROOF_PARAM
} from "./ui/connectRequest";
import { computeTokenProof, isValidTokenProof } from "./ui/pairing";
import en from "../public/_locales/en/messages.json";

import type { PageMessage } from "./types";

const openChannel = vi.hoisted(() => vi.fn());
vi.mock("./channel", () => ({ Channel: { open: openChannel } }));

const PAGE_MESSAGES: Record<PageMessage["type"], true> = {
  connectionRequested: true,
  getCandidates: true,
  connect: true,
  keepalive: true,
  getStatus: true,
  disconnect: true
};

function setup() {
  const chromeStub = createChromeStub();
  vi.stubGlobal("chrome", chromeStub.stub);
  const listeners = new ChromeListeners();
  const registry = new TabRegistry(listeners);
  const groups = new TabGroupManager(registry, listeners);
  const picker = new TabPicker(registry, groups);
  const broker = new ConnectionBroker(registry, groups, picker, listeners);
  const fake = createFakeChannel();
  openChannel.mockResolvedValue(fake.channel);
  return { ...chromeStub, registry, broker, ...fake };
}

afterEach(() => {
  vi.unstubAllGlobals();
  openChannel.mockReset();
});

describe("contract: connect page", () => {
  const { params } = contract.connectPage;
  const { relayUrl } = contract.tokenProofVector;

  it("reads every parameter under the contract's name", () => {
    const search = new URLSearchParams({
      [params.relayUrl!]: relayUrl,
      [params.client!]: JSON.stringify({ name: "Research tool" }),
      [params.protocolVersion!]: String(contract.protocolVersion),
      [params.tabGroupTitle!]: "Research",
      [params.tabGroupColor!]: "blue",
      [params.background!]: "true",
      [params.tokenProof!]: "proof-value"
    });
    expect(parseConnectRequest(`?${search}`)).toEqual({
      request: {
        relayUrl,
        clientName: "Research tool",
        tabGroup: { title: "Research", color: "blue" },
        background: true,
        tokenProof: "proof-value"
      }
    });
    search.set(params.tabGroup!, "false");
    expect(parseConnectRequest(`?${search}`)).not.toHaveProperty("request.tabGroup");
  });

  it("speaks the contract's protocol version and drops the proof under its name", () => {
    expect(SUPPORTED_PROTOCOL_VERSION).toBe(contract.protocolVersion);
    expect(TOKEN_PROOF_PARAM).toBe(params.tokenProof);
  });

  it("computes and accepts the token proof of the vector", async () => {
    const { token, proof } = contract.tokenProofVector;
    expect(await computeTokenProof(token, relayUrl)).toBe(proof);
    const store = { getItem: () => token, setItem: () => {}, removeItem: () => {} };
    expect(await isValidTokenProof(proof, relayUrl, store)).toBe(true);
  });
});

describe("contract: names", () => {
  it("handles exactly the contract's commands", () => {
    expect(stringsIn("clientSession.ts", ts.isCaseClause).sort()).toEqual(
      [...contract.commands].sort()
    );
  });

  it("sends exactly the contract's events", () => {
    const { registry, channel, sent } = setup();
    const session = new ClientSession(channel, registry, {
      clientName: "Mokun",
      background: false
    });
    session.tabClaimed(tab(1));
    session.tabReleased(1);
    session.tabClosed(1, { windowId: 1, isWindowClosing: false });
    session.debuggerDetached(1, "canceled_by_user");
    session.cdpEvent({ tabId: 1 }, "Page.loadEventFired");
    session.didInitialize();
    session.paired("invented-token");
    expect([...new Set(sent.map((event) => event.method))].sort()).toEqual(
      [...contract.events, contract.pairing.event].sort()
    );
    expect(sent.at(-1)?.params).toEqual({ [contract.pairing.param]: "invented-token" });
  });

  it("names the page messages of the contract", () => {
    expect(Object.keys(PAGE_MESSAGES).sort()).toEqual([...contract.pageMessages].sort());
  });

  it("shows the contract's message for each error key", () => {
    expect(USER_ERROR_MESSAGES).toEqual(contract.userErrorMessages);
    for (const message of Object.values(contract.userErrorMessages))
      expect(en).toHaveProperty(message);
  });
});

describe("contract: connection", () => {
  async function connect(world: ReturnType<typeof setup>, selectedTabs: number[]) {
    world.addTab(50);
    for (const id of selectedTabs) world.addTab(id);
    await world.broker.request(50, contract.tokenProofVector.relayUrl);
    await world.broker.connect(
      50,
      { clientName: "Mokun", background: false, pairToken: "invented-token" },
      { tabIds: selectedTabs }
    );
  }

  it("sends the pairing message after all tab events and before the handshake ends", async () => {
    const world = setup();
    await connect(world, [1, 2]);
    const [tabEvent, paired, initialized] = contract.pairing.order;
    expect(world.sent.map((event) => event.method)).toEqual([
      tabEvent,
      tabEvent,
      paired,
      initialized
    ]);
  });

  it("closes with the contract's reason when the user disconnects", async () => {
    const world = setup();
    await connect(world, [1]);
    world.broker.disconnect(1);
    expect(world.channel.close).toHaveBeenCalledWith(contract.closeReasons.userDisconnected);
  });
});

describe("contract: tab group", () => {
  const { defaultTitle, defaultColor, orphanColor, allowedColors } = contract.tabGroup;

  function register(color: string | undefined, title?: string) {
    const world = createChromeStub();
    vi.stubGlobal("chrome", world.stub);
    const listeners = new ChromeListeners();
    const registry = new TabRegistry(listeners);
    const groups = new TabGroupManager(registry, listeners);
    const { channel } = createFakeChannel();
    const session = new ClientSession(channel, registry, {
      clientName: "Mokun",
      background: false,
      tabGroup: { ...(color === undefined ? {} : { color }), ...(title ? { title } : {}) }
    });
    groups.register(session);
    return { ...world, registry, groups, session };
  }

  it("styles a group with the default title and colour, and greys it when its client left", async () => {
    const { registry, session, groups, stub, addTab } = register(undefined);
    registry.claim(addTab(1), session);
    await vi.waitFor(() =>
      expect(stub.tabGroups.update).toHaveBeenCalledWith(7, {
        color: defaultColor,
        title: defaultTitle
      })
    );
    await groups.orphan(session);
    expect(stub.tabGroups.update).toHaveBeenLastCalledWith(7, { color: orphanColor });
  });

  it.each(contract.tabGroup.numberedTitles)(
    "titles a group %s as the client asks",
    async (title) => {
      const { registry, session, stub, addTab } = register(undefined, title);
      registry.claim(addTab(1), session);
      await vi.waitFor(() =>
        expect(stub.tabGroups.update).toHaveBeenCalledWith(7, { color: defaultColor, title })
      );
    }
  );

  it.each(allowedColors)("allows the colour %s", (color) => {
    expect(() => register(color)).not.toThrow();
  });

  it("allows no other colour", () => {
    expect(() => register(orphanColor)).toThrow(`Use one of: ${allowedColors.join(", ")}.`);
  });
});
