import { describe, expect, it, vi } from "vitest";
import { ReadAloudController, type ReadAloudDeps } from "./read-aloud-controller.js";
import {
  audioFrameBytes,
  fakeApi,
  fakePlayer,
  fakePort,
  fakeTransport,
  frameBytes
} from "./speech-test-kit.js";

function setup(options: { api?: ReturnType<typeof fakeApi>; talkActive?: boolean } = {}) {
  const portKit = fakePort(options.api);
  const transportKit = fakeTransport();
  const players: Array<ReturnType<typeof fakePlayer>> = [];
  const ensureTerms = vi.fn(async () => true);
  const prepareAudio = vi.fn();
  const deps: ReadAloudDeps = {
    port: () => portKit.port,
    transport: () => transportKit.transport,
    createPlayer: (events) => {
      const player = fakePlayer(events);
      players.push(player);
      return player;
    },
    ensureTerms,
    prepareAudio,
    talkActive: () => options.talkActive ?? false
  };
  return {
    controller: new ReadAloudController(deps),
    ...portKit,
    ...transportKit,
    players,
    ensureTerms,
    prepareAudio
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ReadAloudController", () => {
  it("synthesizes the message in the chat on screen and plays the stream", async () => {
    const kit = setup();
    expect(kit.controller.toggle("m1", " Hello there ")).toBe(true);
    expect(kit.controller.speakingMessageId()).toBe("m1");
    expect(kit.prepareAudio).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    expect(kit.api.synthesize).toHaveBeenCalledWith({
      sessionId: "chat-1",
      text: "Hello there",
      messageId: "m1"
    });
    expect(kit.opens[0]).toMatchObject({ connectionId: "conn-1", streamId: "read-1" });

    kit.opens[0]!.deliver(audioFrameBytes("r.0", 0, 11));
    expect(kit.players[0]!.frames).toHaveLength(1);
    kit.opens[0]!.deliver(frameBytes({ kind: "end", seq: 1, reason: "done" }));
    kit.opens[0]!.finish({ outcome: "ended" });
    await vi.waitFor(() => expect(kit.controller.speakingMessageId()).toBeNull());
    expect(kit.players[0]!.flush).toHaveBeenCalled();
    expect(kit.players[0]!.dispose).toHaveBeenCalled();
  });

  it("stops on a second toggle of the same message and cancels the stream", async () => {
    const kit = setup();
    kit.controller.toggle("m1", "Hello");
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    expect(kit.controller.toggle("m1", "Hello")).toBe(false);
    expect(kit.controller.speakingMessageId()).toBeNull();
    expect(kit.api.cancel).toHaveBeenCalledWith("read-1");
    expect(kit.opens[0]!.cancelled).toBe(true);
  });

  it("replaces the message being read when another is toggled", async () => {
    const kit = setup();
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    kit.controller.toggle("m2", "Two");
    expect(kit.controller.speakingMessageId()).toBe("m2");
    expect(kit.opens[0]!.cancelled).toBe(true);
    await vi.waitFor(() => expect(kit.opens).toHaveLength(2));
  });

  it("stops when another chat is shown", async () => {
    const kit = setup();
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    kit.focus(null);
    expect(kit.controller.speakingMessageId()).toBe("m1");
    kit.focus("chat-2");
    expect(kit.controller.speakingMessageId()).toBeNull();
    expect(kit.listenerCount()).toBe(0);
  });

  it("asks for the terms again when the runtime says they moved on", async () => {
    const api = fakeApi({
      synthesize: vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          message: "terms",
          refusal: { code: "terms_required", message: "terms" }
        })
        .mockResolvedValueOnce({ ok: true, value: { streamId: "read-2" } })
    });
    const kit = setup({ api });
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    expect(kit.ensureTerms).toHaveBeenLastCalledWith(api, { force: true });
    expect(kit.opens[0]!.streamId).toBe("read-2");
  });

  it("ends quietly, without a failure, when the user declines the terms", async () => {
    const kit = setup();
    kit.ensureTerms.mockResolvedValueOnce(false);
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() => expect(kit.controller.speakingMessageId()).toBeNull());
    expect(kit.controller.currentFailure()).toBeNull();
    expect(kit.api.synthesize).not.toHaveBeenCalled();
  });

  it("surfaces a refusal as a failure and clears the speaking message", async () => {
    const api = fakeApi({
      synthesize: vi.fn(async () => ({
        ok: false,
        message: "busy",
        refusal: { code: "too_many_streams", message: "busy" }
      }))
    });
    const kit = setup({ api });
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() =>
      expect(kit.controller.currentFailure()).toEqual({ kind: "too-many-streams" })
    );
    expect(kit.controller.speakingMessageId()).toBeNull();
    kit.controller.dismissFailure();
    expect(kit.controller.currentFailure()).toBeNull();
  });

  it("surfaces a lost connection", async () => {
    const kit = setup();
    kit.controller.toggle("m1", "One");
    await vi.waitFor(() => expect(kit.opens).toHaveLength(1));
    kit.opens[0]!.finish({ outcome: "failed", failure: { kind: "network", message: "reset" } });
    await vi.waitFor(() =>
      expect(kit.controller.currentFailure()).toEqual({ kind: "connection-lost" })
    );
  });

  it("does nothing for an empty text and stays out of talk mode's way", () => {
    const kit = setup();
    expect(kit.controller.toggle("m1", "   ")).toBe(false);
    const busy = setup({ talkActive: true });
    expect(busy.controller.toggle("m1", "Hello")).toBe(false);
    expect(busy.controller.speakingMessageId()).toBeNull();
  });

  it("reports unavailable without a bound runtime or native shell", async () => {
    const kit = setup();
    const unbound = new ReadAloudController({
      port: () => null,
      transport: () => kit.transport,
      createPlayer: (events) => fakePlayer(events),
      ensureTerms: async () => true,
      prepareAudio() {},
      talkActive: () => false
    });
    expect(unbound.toggle("m1", "Hello")).toBe(false);
    expect(unbound.currentFailure()).toEqual({ kind: "unavailable" });
    await settle();
  });

  it("notifies listeners when the message or the failure changes", async () => {
    const kit = setup();
    const listener = vi.fn();
    kit.controller.subscribe(listener);
    kit.controller.toggle("m1", "One");
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    kit.controller.stop();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
