import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  ChromeConnectError,
  ChromeConnector,
  type ExtensionPageOpener
} from "./extension-connect.js";
import { FakeExtension } from "./extension-fixture.js";
import { createMemorySecretStore } from "../../../utils/os-secret-store.js";
import { ChromePairingStore, chromePairingPath } from "./extension-pairing.js";
import { tokenProof } from "./extension-relay.js";
import { MOKUN_DEV_EXTENSION_ID, type ExtensionProfile } from "./extension-profiles.js";
import type { ExtensionRelay } from "./extension-relay.js";

const PROFILE: ExtensionProfile = {
  id: "chrome:Default",
  browser: "chrome",
  browserName: "Google Chrome",
  profileName: "Person One",
  userDataDir: "/invented/chrome",
  profileDir: "Default",
  extensionId: MOKUN_DEV_EXTENSION_ID,
  executablePath: "/invented/chrome/bin"
};

const extensions: FakeExtension[] = [];
const relays: ExtensionRelay[] = [];

afterEach(() => {
  for (const extension of extensions.splice(0)) extension.close();
  for (const relay of relays.splice(0)) relay.stop();
});

/** The connect page: opens the relay's extension socket when `reaction` says the user lets it. */
function page(url: string): { relayUrl: string; proof: string | null } {
  const params = new URL(url).searchParams;
  return { relayUrl: params.get("mcpRelayUrl") ?? "", proof: params.get("tokenProof") };
}

async function connectPage(relayUrl: string, pair?: string): Promise<void> {
  const extension = await new FakeExtension().connect(relayUrl);
  extensions.push(extension);
  if (pair) extension.event("mokun.paired", { token: pair });
  extension.handshake([3]);
}

function connector(
  open: ExtensionPageOpener,
  waitMs: { paired: number; asking: number; ceiling?: number } = { paired: 80, asking: 80 },
  profiles = [PROFILE]
) {
  const pairing = new ChromePairingStore(
    chromePairingPath(makeTempDirSync("mokun-connect-")),
    createMemorySecretStore()
  );
  return {
    pairing,
    connector: new ChromeConnector({ pairing, profiles: async () => profiles, open, waitMs })
  };
}

describe("ChromeConnector", () => {
  it("tells the model when the extension is installed nowhere", async () => {
    const { connector: subject } = connector(async () => undefined, undefined, []);
    const error = await subject.connect().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChromeConnectError);
    expect((error as ChromeConnectError).kind).toBe("unavailable");
  });

  it("waits for the user without a token, keeps the relay, and attaches on the next call", async () => {
    const opened: string[] = [];
    const { connector: subject, pairing } = connector(async ({ url }) => {
      opened.push(url);
    });
    const first = await subject.connect().catch((caught: unknown) => caught);
    expect((first as ChromeConnectError).kind).toBe("awaiting-user");
    expect(String(first)).toMatch(/Google Chrome/);
    expect(page(opened[0] ?? "").proof).toBeNull();

    // The user presses Allow, ticking "connect without asking": the extension pairs and connects.
    await connectPage(page(opened[0] ?? "").relayUrl, "paired-token");
    const second = await subject.connect();
    relays.push(second.relay);
    expect(second.relay.isConnected).toBe(true);
    expect(opened).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await pairing.get("chrome:Default")).toBe("paired-token");
  });

  it("connects without asking when a token is stored", async () => {
    const opened: string[] = [];
    const { connector: subject, pairing } = connector(async ({ url }) => {
      opened.push(url);
      await connectPage(page(url).relayUrl);
    });
    await pairing.set("chrome:Default", "stored-token");
    const { relay } = await subject.connect();
    relays.push(relay);
    const sent = page(opened[0] ?? "");
    expect(sent.proof).toBe(tokenProof("stored-token", sent.relayUrl));
    expect(opened[0]).not.toContain("stored-token");
    expect(new URL(opened[0] ?? "").searchParams.has("token")).toBe(false);
    expect(opened).toHaveLength(1);
  });

  it("keeps a stored token the extension did not accept: its page asks, nothing is wiped", async () => {
    const opened: string[] = [];
    const { connector: subject, pairing } = connector(async ({ url }) => {
      opened.push(url);
    });
    await pairing.set("chrome:Default", "rotated-away");
    const first = await subject.connect().catch((caught: unknown) => caught);
    expect((first as ChromeConnectError).kind).toBe("awaiting-user");
    // The page asks like a first connect; the user answers without pairing again.
    await connectPage(page(opened[0] ?? "").relayUrl);
    const { relay } = await subject.connect();
    relays.push(relay);
    expect(opened).toHaveLength(1);
    expect(await pairing.get("chrome:Default")).toBe("rotated-away");
  });

  it("opens the connect page in the background, so the user's browser stays where it is", async () => {
    const opened: string[] = [];
    const { connector: subject } = connector(async ({ url }) => {
      opened.push(url);
    });
    await subject.connect().catch(() => undefined);
    expect(new URL(opened[0] ?? "").searchParams.get("background")).toBe("true");
    subject.dispose();
  });

  it("ends a relay nobody answered within the ceiling, and starts a fresh connect", async () => {
    const opened: string[] = [];
    const { connector: subject } = connector(
      async ({ url }) => {
        opened.push(url);
      },
      { paired: 30, asking: 30, ceiling: 20 }
    );
    await subject.connect().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await subject.connect().catch(() => undefined);
    expect(opened).toHaveLength(2);
    expect(page(opened[0] ?? "").relayUrl).not.toBe(page(opened[1] ?? "").relayUrl);
    subject.dispose();
  });

  it("opens a new relay after the waiting one died", async () => {
    const opened: string[] = [];
    const { connector: subject } = connector(async ({ url }) => {
      opened.push(url);
    });
    await subject.connect().catch(() => undefined);
    subject.dispose();
    await subject.connect().catch(() => undefined);
    expect(opened).toHaveLength(2);
    expect(page(opened[0] ?? "").relayUrl).not.toBe(page(opened[1] ?? "").relayUrl);
    subject.dispose();
  });
});
