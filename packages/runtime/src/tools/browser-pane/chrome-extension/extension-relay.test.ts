import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeExtension, FakePlaywright, refusal } from "./extension-fixture.js";
import { MOKUN_DEV_EXTENSION_ID } from "./extension-profiles.js";
import { ExtensionRelay, redactRelaySecrets, tokenProof } from "./extension-relay.js";

const relays: ExtensionRelay[] = [];

async function startRelay(onPaired = vi.fn()): Promise<ExtensionRelay> {
  const relay = new ExtensionRelay({
    clientName: "Mokun",
    tabGroup: { title: "Mokun", color: "orange" },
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

/** A relay with a connected extension that owns tab 7 and answers `Target.getTargetInfo`. */
async function connectedRelay() {
  const relay = await startRelay();
  const extension = await new FakeExtension().connect(relay.extensionEndpoint());
  extension.answers.set("chrome.debugger.sendCommand", (params) =>
    params[1] === "Target.getTargetInfo"
      ? { targetInfo: { targetId: "T7", type: "page", url: "about:blank" } }
      : { ok: true }
  );
  extension.handshake([7]);
  await relay.ready;
  const playwright = await new FakePlaywright().connect(relay.cdpEndpoint());
  return { relay, extension, playwright };
}

describe("ExtensionRelay ordering", () => {
  it("forwards an answer before the event that followed it", async () => {
    const { extension, playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    const attached = await playwright.until((m) => m.method === "Target.attachedToTarget");
    const sessionId = (attached.params as { sessionId: string }).sessionId;
    extension.answers.set("chrome.debugger.sendCommand", () => {
      // The answer and the browser's next event arrive together, as they do
      // when a paused popup answers everything queued for it at once.
      const release = extension.hold();
      queueMicrotask(() => {
        extension.event("chrome.debugger.onEvent", [
          { tabId: 7 },
          "Runtime.executionContextCreated",
          {}
        ]);
        release();
      });
      return { frameTree: {} };
    });

    const answer = await playwright.call("Page.getFrameTree", {}, sessionId);
    await playwright.until((m) => m.method === "Runtime.executionContextCreated");

    const order = playwright.received;
    expect(order.indexOf(answer)).toBeLessThan(
      order.findIndex((m) => m.method === "Runtime.executionContextCreated")
    );
  });
});

describe("ExtensionRelay endpoints", () => {
  it("listens on loopback under an unguessable path, one per relay", async () => {
    const relay = await startRelay();
    const other = await startRelay();
    expect(relay.cdpEndpoint()).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/cdp\/[0-9a-f-]{36}$/);
    expect(relay.extensionEndpoint()).toMatch(
      /^ws:\/\/127\.0\.0\.1:\d+\/extension\/[0-9a-f-]{36}$/
    );
    expect(relay.cdpEndpoint()).not.toBe(other.cdpEndpoint());
  });

  it("proves the token for one relay only", async () => {
    const relay = await startRelay();
    const other = await startRelay();
    expect(tokenProof("t", relay.extensionEndpoint())).not.toBe(
      tokenProof("t", other.extensionEndpoint())
    );
    expect(tokenProof("t", relay.extensionEndpoint())).not.toBe(
      tokenProof("u", relay.extensionEndpoint())
    );
  });

  it("keeps the CDP secret out of the connect URL and out of error text", async () => {
    const relay = await startRelay();
    const cdpSecret = relay.cdpEndpoint().split("/").pop() ?? "";
    expect(cdpSecret).toHaveLength(36);
    expect(relay.connectPageUrl(MOKUN_DEV_EXTENSION_ID, "t")).not.toContain(cdpSecret);
    expect(relay.extensionEndpoint()).not.toContain(cdpSecret);
    const text = `connect ECONNREFUSED ${relay.cdpEndpoint()} and ${relay.extensionEndpoint()}`;
    const redacted = redactRelaySecrets(text);
    expect(redacted).not.toContain(cdpSecret);
    expect(redacted).not.toContain(relay.extensionEndpoint().split("/").pop() ?? "");
    expect(redacted).toContain("/cdp/<redacted>");
  });

  it("refuses a wrong path, a foreign host name and the wrong kind of caller", async () => {
    const relay = await startRelay();
    const wrongPath = relay.cdpEndpoint().replace(/\/cdp\/.*/, "/cdp/not-the-secret");
    expect(await refusal(wrongPath)).not.toBe("opened");
    expect(await refusal(relay.cdpEndpoint(), { host: "attacker.example" })).not.toBe("opened");
    // A web page carries an Origin; the CDP endpoint is for Playwright only.
    expect(await refusal(relay.cdpEndpoint(), { origin: "https://page.example" })).not.toBe(
      "opened"
    );
    // The extension endpoint takes only a trusted extension page.
    expect(await refusal(relay.extensionEndpoint())).not.toBe("opened");
    expect(
      await refusal(relay.extensionEndpoint(), {
        origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      })
    ).not.toBe("opened");
    expect(
      await refusal(relay.extensionEndpoint(), {
        origin: `chrome-extension://${MOKUN_DEV_EXTENSION_ID}`
      })
    ).toBe("opened");
  });

  it("builds the connect page of the contract", async () => {
    const relay = await startRelay();
    const url = new URL(relay.connectPageUrl(MOKUN_DEV_EXTENSION_ID, "pairing-token"));
    expect(`${url.protocol}//${url.host}`).toBe(`chrome-extension://${MOKUN_DEV_EXTENSION_ID}`);
    expect(url.pathname).toBe("/connect.html");
    expect(url.searchParams.get("mcpRelayUrl")).toBe(relay.extensionEndpoint());
    expect(url.searchParams.get("protocolVersion")).toBe("2");
    expect(JSON.parse(url.searchParams.get("client") ?? "{}")).toEqual({ name: "Mokun" });
    expect(url.searchParams.get("tabGroupTitle")).toBe("Mokun");
    expect(url.searchParams.get("tabGroupColor")).toBe("orange");
    // The token never travels in the URL: only its proof for this relay.
    expect(url.searchParams.has("token")).toBe(false);
    expect(url.toString()).not.toContain("pairing-token");
    expect(url.searchParams.get("tokenProof")).toBe(
      tokenProof("pairing-token", relay.extensionEndpoint())
    );
    expect(url.searchParams.get("tokenProof")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("background")).toBe("true");
    expect(
      new URL(relay.connectPageUrl(MOKUN_DEV_EXTENSION_ID)).searchParams.has("tokenProof")
    ).toBe(false);
  });
});

describe("ExtensionRelay handshake", () => {
  it("is ready only after the extension reported its tabs", async () => {
    const relay = await startRelay();
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    let ready = false;
    void relay.ready.then(() => {
      ready = true;
    });
    extension.event("chrome.tabs.onCreated", [
      { id: 1, index: 0, windowId: 1, active: true, pinned: false }
    ]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ready).toBe(false);
    extension.event("extension.initialized", []);
    await relay.ready;
    expect(relay.isConnected).toBe(true);
  });

  it("consumes the pairing message and never forwards it to Playwright", async () => {
    const onPaired = vi.fn();
    const relay = await startRelay(onPaired);
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    extension.event("mokun.paired", { token: "tok-1" });
    extension.event("mokun.paired", { token: "" });
    extension.event("mokun.paired", {});
    extension.handshake([7]);
    await relay.ready;
    const playwright = await new FakePlaywright().connect(relay.cdpEndpoint());
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    expect(onPaired).toHaveBeenCalledTimes(1);
    expect(onPaired).toHaveBeenCalledWith("tok-1");
    expect(playwright.received.some((message) => message.method === "mokun.paired")).toBe(false);
  });

  it("rejects a Playwright client before the extension is there, and a second of each", async () => {
    const relay = await startRelay();
    const early = await new FakePlaywright().connect(relay.cdpEndpoint());
    await new Promise((resolve) => setTimeout(resolve, 30));
    // The relay closed it: a call gets no answer, so only the socket state is observable.
    expect(early.received).toEqual([]);
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    const second = await new FakeExtension().connect(relay.extensionEndpoint());
    expect(await second.closed).toMatch(/Another extension connection/);
    extension.handshake([1]);
    await relay.ready;
  });

  it("is spent when Playwright disconnects: the extension is told, the tabs stay", async () => {
    const { relay, extension, playwright } = await connectedRelay();
    playwright.close();
    await extension.closed;
    expect(relay.isStopped).toBe(true);
    expect(extension.commands.map((command) => command.method)).not.toContain("chrome.tabs.remove");
  });

  it("fails `ready` when the extension leaves before the handshake", async () => {
    const relay = await startRelay();
    const extension = await new FakeExtension().connect(relay.extensionEndpoint());
    extension.close();
    await expect(relay.ready).rejects.toThrow(/disconnected before initialization/);
  });
});

describe("ExtensionRelay commands", () => {
  it("attaches the known tabs on auto-attach and announces them to Playwright", async () => {
    const { extension, playwright } = await connectedRelay();
    const answer = await playwright.call("Target.setAutoAttach", {
      autoAttach: true,
      flatten: true
    });
    expect(answer.result).toEqual({});
    expect(extension.commands.map((command) => command.method)).toEqual([
      "chrome.debugger.attach",
      "chrome.debugger.sendCommand"
    ]);
    expect(extension.commands[0]?.params).toEqual([{ tabId: 7 }, "1.3"]);
    const attached = playwright.eventsOf("Target.attachedToTarget")[0]?.params as Record<
      string,
      unknown
    >;
    expect(attached.sessionId).toBe("pw-tab-1");
    expect(attached.targetInfo).toMatchObject({ targetId: "T7", attached: true });
  });

  it("forwards a command of a tab session to that tab, and browser-level ones through any tab", async () => {
    const { extension, playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    await playwright.call("Page.navigate", { url: "https://garden.example/" }, "pw-tab-1");
    await playwright.call("Storage.getCookies", {});
    const sent = extension.commands.filter(
      (command) => command.method === "chrome.debugger.sendCommand"
    );
    expect(sent.at(-2)?.params).toEqual([
      { tabId: 7 },
      "Page.navigate",
      { url: "https://garden.example/" }
    ]);
    expect(sent.at(-1)?.params).toEqual([{ tabId: 7 }, "Storage.getCookies", {}]);
  });

  it("answers an unknown session with an error instead of reaching a tab", async () => {
    const { extension, playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    const before = extension.commands.length;
    const answer = await playwright.call("Page.navigate", { url: "x" }, "pw-tab-99");
    expect(answer.error).toMatchObject({ message: expect.stringContaining("No tab found") });
    expect(extension.commands.length).toBe(before);
  });

  it("turns Target.createTarget and closeTarget into chrome.tabs commands", async () => {
    const { extension, playwright } = await connectedRelay();
    extension.answers.set("chrome.tabs.create", () => ({
      id: 9,
      index: 1,
      windowId: 1,
      active: true,
      pinned: false
    }));
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    const created = await playwright.call("Target.createTarget", { url: "about:blank" });
    expect(created.result).toEqual({ targetId: "T7" });
    const create = extension.commands.find((command) => command.method === "chrome.tabs.create");
    expect(create?.params).toEqual([{ url: "about:blank", active: false }]);
    await playwright.call("Target.closeTarget", { targetId: "T7" });
    expect(extension.commands.some((command) => command.method === "chrome.tabs.remove")).toBe(
      true
    );
  });

  it("forgets a tab the extension lost and tells Playwright", async () => {
    const { extension, playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    extension.event("chrome.debugger.onDetach", [{ tabId: 7 }, "target_closed"]);
    const detached = await playwright.until(
      (message) => message.method === "Target.detachedFromTarget"
    );
    expect(detached.params).toMatchObject({ sessionId: "pw-tab-1", targetId: "T7" });
  });
});

describe("ExtensionRelay second DevTools sessions", () => {
  it("serves newCDPSession as an alias of the tab: commands run on the tab, page events reach both", async () => {
    const { extension, playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    // Playwright asks through a browser-level session, then attaches the page's target on it.
    const browserSession = (await playwright.call("Target.attachToBrowserTarget")).result as {
      sessionId: string;
    };
    const attached = await playwright.call(
      "Target.attachToTarget",
      { targetId: "T7", flatten: true },
      browserSession.sessionId
    );
    expect(attached.result).toEqual({ sessionId: "pw-alias-1" });
    await playwright.call("Security.enable", {}, "pw-alias-1");
    expect(extension.commands.at(-1)?.params).toEqual([{ tabId: 7 }, "Security.enable", {}]);

    extension.event("chrome.debugger.onEvent", [
      { tabId: 7 },
      "Page.loadEventFired",
      { timestamp: 1 }
    ]);
    await playwright.until(
      (message) => message.sessionId === "pw-alias-1" && message.method === "Page.loadEventFired"
    );
    expect(playwright.eventsOf("Page.loadEventFired").map((event) => event.sessionId)).toEqual([
      "pw-tab-1",
      "pw-alias-1"
    ]);

    const detach = await playwright.call("Target.detachFromTarget", { sessionId: "pw-alias-1" });
    expect(detach.result).toEqual({});
    extension.event("chrome.debugger.onEvent", [{ tabId: 7 }, "Page.frameNavigated", {}]);
    await playwright.until((message) => message.method === "Page.frameNavigated");
    expect(playwright.eventsOf("Page.frameNavigated").map((event) => event.sessionId)).toEqual([
      "pw-tab-1"
    ]);
  });

  it("refuses a second session for something that is not a tab", async () => {
    const { playwright } = await connectedRelay();
    await playwright.call("Target.setAutoAttach", { autoAttach: true });
    const answer = await playwright.call("Target.attachToTarget", {
      targetId: "frame-1",
      flatten: true
    });
    expect(answer.error).toMatchObject({
      message: expect.stringContaining("second DevTools session")
    });
  });
});
