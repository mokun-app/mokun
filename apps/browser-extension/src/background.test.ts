import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeStub, createFakeChannel } from "./test/chromeStub";
import { contract } from "./test/contract";

import type { PageMessage } from "./types";

const openChannel = vi.hoisted(() => vi.fn());
vi.mock("./channel", () => ({ Channel: { open: openChannel } }));

const RELAY_URL = contract.tokenProofVector.relayUrl;
const CONNECT_TAB = 50;

type Answer = { success: boolean; error?: string; errorKey?: string; [key: string]: unknown };

// Loads the service worker afresh against a stubbed Chrome.
async function start(world = createChromeStub()) {
  vi.stubGlobal("chrome", world.stub);
  vi.resetModules();
  await import("./background");
  const [listener] = [...world.events.message.listeners];
  const send = (message: PageMessage, tabId = CONNECT_TAB) =>
    new Promise<Answer>((resolve) => {
      const kept = listener!(message, { tab: { id: tabId } }, (answer) =>
        resolve(answer as Answer)
      );
      expect(kept).toBe(true);
    });
  return { ...world, send };
}

const connect: PageMessage = {
  type: "connect",
  options: { clientName: "Mokun", background: false },
  selection: {}
};

beforeEach(() => {
  openChannel.mockResolvedValue(createFakeChannel().channel);
});
afterEach(() => {
  vi.unstubAllGlobals();
  openChannel.mockReset();
});

describe("background message dispatch", () => {
  it("runs a connection from the request to the disconnect", async () => {
    const world = await start();
    world.addTab(CONNECT_TAB);
    expect(await world.send({ type: "connectionRequested", mcpRelayUrl: RELAY_URL })).toEqual({
      success: true
    });
    expect(await world.send({ type: "getCandidates" })).toMatchObject({
      success: true,
      groups: [],
      tabs: []
    });
    expect(await world.send(connect)).toEqual({ success: true });
    expect(await world.send({ type: "getStatus" })).toEqual({
      success: true,
      sessions: [{ id: 1, clientName: "Mokun", tabIds: [CONNECT_TAB] }]
    });
    expect(await world.send({ type: "disconnect", sessionId: 1 })).toEqual({ success: true });
    expect(await world.send({ type: "getStatus" })).toMatchObject({ sessions: [] });
    expect(await world.send({ type: "keepalive" })).toEqual({ success: true });
  });

  it("answers a user error with its key", async () => {
    const world = await start();
    expect(await world.send(connect)).toEqual({
      success: false,
      error: "Pending client connection closed",
      errorKey: "requestClosed"
    });
  });

  it("answers any other error without a key", async () => {
    const world = await start();
    world.stub.tabs.query.mockRejectedValue(new Error("Tabs are not available"));
    const answer = await world.send({ type: "getCandidates" });
    expect(answer).toMatchObject({ success: false, error: "Tabs are not available" });
    expect(answer.errorKey).toBeUndefined();
  });

  it("answers no message before the cleanup of the previous worker is done", async () => {
    const world = createChromeStub();
    let cleanUp!: () => void;
    world.stub.debugger.getTargets.mockReturnValue(
      new Promise<never[]>((resolve) => (cleanUp = () => resolve([])))
    );
    const worker = await start(world);
    const answered = vi.fn();
    const answer = worker.send({ type: "getStatus" }).then(answered);
    // A macrotask later every promise that could resolve has done so.
    await new Promise((resolve) => setImmediate(resolve));
    expect(answered).not.toHaveBeenCalled();
    cleanUp();
    await answer;
    expect(answered).toHaveBeenCalledWith({ success: true, sessions: [] });
  });

  it("opens the manage page on the toolbar icon, or focuses the open one", async () => {
    const world = await start();
    world.stub.tabs.query.mockResolvedValueOnce([]);
    world.events.actionClick.emit();
    const url = "chrome-extension://invented/manage.html";
    await vi.waitFor(() => expect(world.stub.tabs.create).toHaveBeenCalledWith({ url }));
    world.stub.tabs.query.mockResolvedValueOnce([world.addTab(3, { url, windowId: 4 })]);
    world.events.actionClick.emit();
    await vi.waitFor(() =>
      expect(world.stub.windows.update).toHaveBeenCalledWith(4, { focused: true })
    );
    expect(world.stub.tabs.update).toHaveBeenCalledWith(3, { active: true });
    expect(world.stub.tabs.create).toHaveBeenCalledTimes(1);
  });
});
