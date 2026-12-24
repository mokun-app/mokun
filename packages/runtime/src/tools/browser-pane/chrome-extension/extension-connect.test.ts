import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { BrowserConnectError } from "../browser-pane-connection.js";
import { ChromeConnector, type ExtensionPageOpener } from "./extension-connect.js";
import { FakeExtension } from "./extension-fixture.js";
import { runWithObservedToolResults } from "../../../utils/tool-call-context.js";
import { createMemorySecretStore } from "../../../utils/os-secret-store.js";
import { ChromePairingStore, chromePairingPath } from "./extension-pairing.js";
import { USER_DISCONNECTED } from "./extension-protocol.js";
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

/** `run` as a `browser` call of the conversation after `messages` user messages. */
function inTurn<T>(messages: number, subject: ChromeConnector, run: () => T): T {
  const user = { texts: Array.from({ length: messages }, () => "go on"), nonText: false };
  return runWithObservedToolResults(
    () => Object.assign([], { user }),
    () => {
      subject.noteCall();
      return run();
    }
  );
}

const until = async (met: () => boolean): Promise<void> => {
  for (let tries = 0; !met() && tries < 100; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe("a connection the user ends", () => {
  async function connected() {
    const opened: string[] = [];
    let answers = true;
    const made = connector(async ({ url }) => {
      opened.push(url);
      if (answers) await connectPage(page(url).relayUrl);
    });
    await made.pairing.set("chrome:Default", "stored-token");
    const { relay } = await inTurn(1, made.connector, () => made.connector.connect());
    relays.push(relay);
    return { ...made, opened, relay, stopAnswering: () => (answers = false) };
  }

  it("is not made again in the run the user stopped, and asks them in a later one", async () => {
    const { connector: subject, opened, stopAnswering } = await connected();
    expect(subject.state).toBe("connected");
    inTurn(3, subject, () => undefined);
    extensions.at(-1)!.close(USER_DISCONNECTED);
    await until(() => subject.state !== "connected");
    expect(subject.state).toBe("disconnected_by_user");

    const refused = await inTurn(3, subject, () => subject.connect()).catch((e: unknown) => e);
    expect((refused as BrowserConnectError).kind).toBe("disconnected");
    expect(String(refused)).toMatch(/Google Chrome/);
    expect(opened).toHaveLength(1);

    // A new message may ask again, but without the stored token: the user decides and picks tabs.
    stopAnswering();
    const asked = await inTurn(4, subject, () => subject.connect()).catch((e: unknown) => e);
    expect((asked as BrowserConnectError).kind).toBe("awaiting-user");
    expect(page(opened[1] ?? "").proof).toBeNull();
    expect(subject.state).toBe("awaiting_user");
    subject.dispose();
  });

  it("reconnects with the token after any other end", async () => {
    const { connector: subject, opened } = await connected();
    extensions.at(-1)!.close();
    await until(() => subject.state !== "connected");
    expect(subject.state).toBe("connection_ended");
    const again = await inTurn(1, subject, () => subject.connect());
    relays.push(again.relay);
    expect(page(opened[1] ?? "").proof).not.toBeNull();
    expect(subject.connects).toBe(2);
  });

  it("gives two connections two tab groups, and the name back when one ends", async () => {
    const first = await connected();
    const second = await connected();
    const groups = [first, second].map((each) =>
      new URL(each.opened[0] ?? "").searchParams.get("tabGroupTitle")
    );
    expect(groups).toEqual(["Mokun", "Mokun 2"]);
    expect([first.connector.tabGroup, second.connector.tabGroup]).toEqual(groups);
    first.relay.stop();
    const third = await connected();
    expect(third.connector.tabGroup).toBe("Mokun");
  });
});

describe("several browsers with the extension", () => {
  const EDGE = { ...PROFILE, id: "edge:Default", browser: "edge", browserName: "Microsoft Edge" };

  it("takes the paired one until the call names another, then that one", async () => {
    const opened: string[] = [];
    const { connector: subject, pairing } = connector(
      async ({ url, profile }) => {
        opened.push(profile.browserName);
        await connectPage(page(url).relayUrl);
      },
      undefined,
      [EDGE, PROFILE]
    );
    await pairing.set(PROFILE.id, "stored-token");
    relays.push((await subject.connect()).relay);
    expect(subject.others).toEqual(["Microsoft Edge"]);

    expect(await subject.choose("chrome")).toEqual({ moves: false });
    expect(await subject.choose("Edge")).toEqual({ moves: true });
    relays[0]!.stop();
    relays.push((await subject.connect()).relay);
    expect(opened).toEqual(["Google Chrome", "Microsoft Edge"]);
    expect(subject.others).toEqual(["Google Chrome"]);
  });

  it("says where the extension is when the named browser has none", async () => {
    const { connector: subject } = connector(async () => undefined, undefined, [EDGE, PROFILE]);
    const answer = await subject.choose("Firefox");
    expect(answer).toEqual({
      refusal:
        'No browser called "Firefox" has the Mokun extension. It is in: Microsoft Edge, Google Chrome.'
    });
  });
});

describe("ChromeConnector", () => {
  it("tells the model when the extension is installed nowhere", async () => {
    const { connector: subject } = connector(async () => undefined, undefined, []);
    const error = await subject.connect().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BrowserConnectError);
    expect((error as BrowserConnectError).kind).toBe("unavailable");
  });

  it("waits for the user without a token, keeps the relay, and attaches on the next call", async () => {
    const opened: string[] = [];
    const { connector: subject, pairing } = connector(async ({ url }) => {
      opened.push(url);
    });
    const first = await subject.connect().catch((caught: unknown) => caught);
    expect((first as BrowserConnectError).kind).toBe("awaiting-user");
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
    expect((first as BrowserConnectError).kind).toBe("awaiting-user");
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
