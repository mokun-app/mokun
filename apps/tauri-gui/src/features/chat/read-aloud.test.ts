import { afterEach, describe, expect, it, vi } from "vitest";
import { ReadAloudController } from "../../application/speech/read-aloud-controller.js";
import {
  audioFrameBytes,
  fakePlayer,
  fakePort,
  fakeTransport
} from "../../application/speech/speech-test-kit.js";

const kit = vi.hoisted(() => ({ controller: null as unknown }));

vi.mock("../../application/speech/speech-defaults.js", () => ({
  readAloudController: () => kit.controller
}));

import {
  dismissReadAloudFailure,
  getReadAloudFailure,
  getSpeakingMessageId,
  stopReadAloud,
  subscribeSpeakingMessageId,
  toggleReadAloud
} from "./read-aloud.js";

function install(options: { shell?: boolean; talkActive?: boolean } = {}) {
  const port = fakePort();
  const transport = fakeTransport(options.shell ?? true);
  const players: Array<ReturnType<typeof fakePlayer>> = [];
  kit.controller = new ReadAloudController({
    port: () => port.port,
    transport: () => transport.transport,
    createPlayer: (events) => {
      const player = fakePlayer(events);
      players.push(player);
      return player;
    },
    ensureTerms: async () => true,
    prepareAudio() {},
    talkActive: () => options.talkActive ?? false
  });
  return { port, transport, players };
}

afterEach(() => {
  stopReadAloud();
});

describe("read-aloud facade", () => {
  it("toggles the active message and stops on the second press, on any platform", async () => {
    const { port, transport } = install();
    const listener = vi.fn();
    const unsubscribe = subscribeSpeakingMessageId(listener);

    expect(toggleReadAloud("a1", "Hello there")).toBe(true);
    expect(getSpeakingMessageId()).toBe("a1");
    expect(listener).toHaveBeenCalled();
    await vi.waitFor(() => expect(port.api.synthesize).toHaveBeenCalledOnce());
    expect(port.api.synthesize).toHaveBeenCalledWith({
      sessionId: "chat-1",
      text: "Hello there",
      messageId: "a1"
    });
    await vi.waitFor(() => expect(transport.opens).toHaveLength(1));
    transport.opens[0]!.deliver(audioFrameBytes("r.0", 0, 11));

    expect(toggleReadAloud("a1", "Hello there")).toBe(false);
    expect(getSpeakingMessageId()).toBeNull();
    expect(port.api.cancel).toHaveBeenCalledWith("read-1");
    unsubscribe();
  });

  it("no-ops with a visible failure where the native shell is missing", () => {
    install({ shell: false });
    expect(toggleReadAloud("a1", "Hello")).toBe(false);
    expect(getSpeakingMessageId()).toBeNull();
    expect(getReadAloudFailure()).toEqual({ kind: "unavailable" });
    dismissReadAloudFailure();
    expect(getReadAloudFailure()).toBeNull();
  });

  it("ignores an empty text", () => {
    install();
    expect(toggleReadAloud("a1", "  ")).toBe(false);
    expect(getSpeakingMessageId()).toBeNull();
  });
});
