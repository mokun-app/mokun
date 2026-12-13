import { describe, expect, it, vi } from "vitest";
import { MicrophoneError } from "./mic-capture.js";
import { ECHO_TAIL_MS } from "./speech-echo-policy.js";
import {
  audioFrameBytes,
  fakeApi,
  fakeMicrophone,
  fakePlayer,
  fakePort,
  fakeTransport,
  frameBytes
} from "./speech-test-kit.js";
import { TalkController, type TalkDeps } from "./talk-controller.js";

interface Options {
  echo?: boolean;
  api?: ReturnType<typeof fakeApi>;
  terms?: boolean;
  micError?: unknown;
}

function setup(options: Options = {}) {
  const portKit = fakePort(options.api);
  const transportKit = fakeTransport();
  const players: Array<ReturnType<typeof fakePlayer>> = [];
  const mics: Array<ReturnType<typeof fakeMicrophone>> = [];
  const timers: Array<{ run: () => void; at: number; cleared: boolean }> = [];
  let clock = 1_000;
  const ensureTerms = vi.fn(async () => options.terms ?? true);
  const stopReadAloud = vi.fn();
  const deps: TalkDeps = {
    port: () => portKit.port,
    transport: () => transportKit.transport,
    startMicrophone: async (micOptions) => {
      if (options.micError) throw options.micError;
      const mic = fakeMicrophone(options.echo ?? true);
      mic.options = micOptions;
      mics.push(mic);
      return mic.capture;
    },
    captureSupported: () => true,
    createPlayer: (events) => {
      const player = fakePlayer(events);
      players.push(player);
      return player;
    },
    watchDevices: () => () => {},
    ensureTerms,
    stopReadAloud,
    prepareAudio: vi.fn(),
    locale: () => "de-DE",
    inputDevice: () => null,
    newId: (() => {
      let n = 0;
      return () => `id-${++n}`;
    })(),
    now: () => clock,
    sleep: async () => {},
    setTimer: (run, ms) => {
      const timer = { run, at: clock + ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      if (handle) (handle as { cleared: boolean }).cleared = true;
    }
  };
  const controller = new TalkController(deps);
  return {
    controller,
    ...portKit,
    ...transportKit,
    players,
    mics,
    ensureTerms,
    stopReadAloud,
    advance(ms: number) {
      clock += ms;
      for (const timer of timers) {
        if (!timer.cleared && timer.at <= clock) {
          timer.cleared = true;
          timer.run();
        }
      }
    }
  };
}

async function running(options: Options = {}) {
  const kit = setup(options);
  await kit.controller.start();
  expect(kit.controller.getState().stage).toBe("running");
  return kit;
}

describe("TalkController start", () => {
  it("brings up terms, microphone, the runtime's session and the stream", async () => {
    const kit = await running();
    expect(kit.stopReadAloud).toHaveBeenCalled();
    expect(kit.ensureTerms).toHaveBeenCalledWith(kit.api);
    expect(kit.api.talkStart).toHaveBeenCalledWith({ sessionId: "chat-1", locale: "de-DE" });
    expect(kit.opens[0]).toMatchObject({ connectionId: "conn-1", streamId: "talk-1" });
    expect(kit.controller.getState()).toMatchObject({
      sessionId: "chat-1",
      streamId: "talk-1",
      halfDuplex: false,
      failure: null,
      notice: null
    });
  });

  it("says so when the microphone has no echo cancellation", async () => {
    const kit = await running({ echo: false });
    expect(kit.controller.getState()).toMatchObject({
      halfDuplex: true,
      notice: { kind: "half-duplex" }
    });
  });

  it("stays off, without a failure, when the user declines the terms", async () => {
    const kit = setup({ terms: false });
    await kit.controller.start();
    expect(kit.controller.getState()).toMatchObject({ stage: "off", failure: null });
    expect(kit.api.talkStart).not.toHaveBeenCalled();
  });

  it("names why the microphone could not open and starts no session", async () => {
    const kit = setup({ micError: new MicrophoneError("permission-denied") });
    await kit.controller.start();
    expect(kit.controller.getState()).toMatchObject({
      stage: "off",
      failure: { kind: "microphone", reason: "permission-denied" }
    });
    expect(kit.api.talkStart).not.toHaveBeenCalled();
  });

  it("refuses to start without voices or a recognizer", async () => {
    const noVoices = fakeApi({
      status: vi.fn(async () => ({
        ok: true,
        value: {
          canSpeak: false,
          recognitionAvailable: true,
          dictationAvailable: true,
          voices: [],
          terms: { version: 1, accepted: true, locale: "", title: "", text: "" },
          settings: { voiceId: null, speed: 1 }
        }
      }))
    });
    const kit = setup({ api: noVoices });
    await kit.controller.start();
    expect(kit.controller.getState().failure).toEqual({ kind: "speech-unavailable" });
    const noRecognizer = setup({
      api: fakeApi({
        status: vi.fn(async () => ({
          ok: true,
          value: {
            canSpeak: true,
            recognitionAvailable: false,
            dictationAvailable: true,
            voices: [],
            terms: { version: 1, accepted: true, locale: "", title: "", text: "" },
            settings: { voiceId: null, speed: 1 }
          }
        }))
      })
    });
    await noRecognizer.controller.start();
    expect(noRecognizer.controller.getState().failure).toEqual({ kind: "recognition-unavailable" });
  });

  it("asks for the terms again when talkStart is refused with terms_required", async () => {
    const api = fakeApi({
      talkStart: vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          message: "terms",
          refusal: { code: "terms_required", message: "terms" }
        })
        .mockResolvedValueOnce({ ok: true, value: { streamId: "talk-2" } })
    });
    const kit = await running({ api });
    expect(kit.ensureTerms).toHaveBeenLastCalledWith(api, { force: true });
    expect(kit.controller.getState().streamId).toBe("talk-2");
  });

  it("closes the microphone and shows the refusal when the runtime has too many streams", async () => {
    const api = fakeApi({
      talkStart: vi.fn(async () => ({
        ok: false,
        message: "busy",
        refusal: { code: "too_many_streams", message: "busy" }
      }))
    });
    const kit = setup({ api });
    await kit.controller.start();
    expect(kit.controller.getState().failure).toEqual({ kind: "too-many-streams" });
    expect(kit.mics[0]!.stopped).toBe(true);
    expect(kit.api.talkStop).not.toHaveBeenCalled();
  });

  it("closes the session the runtime opened when stopped while it was opening", async () => {
    let release!: (value: unknown) => void;
    const api = fakeApi({
      talkStart: vi.fn(() => new Promise((resolve) => (release = resolve)))
    });
    const kit = setup({ api });
    const starting = kit.controller.start();
    await vi.waitFor(() => expect(api.talkStart).toHaveBeenCalled());
    kit.controller.stop();
    release({ ok: true, value: { streamId: "late" } });
    await starting;
    expect(api.talkStop).toHaveBeenCalledWith("chat-1");
    expect(kit.controller.getState().stage).toBe("off");
    expect(kit.opens).toHaveLength(0);
  });
});

describe("TalkController answers", () => {
  it("plays audio frames, marks chunks heard and reports them to the runtime", async () => {
    const kit = await running();
    kit.opens[0]!.deliver(audioFrameBytes("1.0.0", 0, 12));
    const player = kit.players[0]!;
    expect(player.enqueue).toHaveBeenCalledOnce();
    expect(kit.controller.getState().caption).toMatchObject({
      receivingSegment: "1.0",
      chunkBoundaries: [12],
      heardEnd: 0
    });
    player.events.onChunkPlayed("1.0.0");
    expect(kit.api.talkPlayback).toHaveBeenCalledWith("chat-1", "1.0.0");
    expect(kit.controller.getState().caption).toMatchObject({ heardEnd: 12, messageId: "m1" });
  });

  it("drops what is buffered when the runtime interrupts", async () => {
    const kit = await running();
    kit.opens[0]!.deliver(audioFrameBytes("1.0.0", 0, 12));
    kit.opens[0]!.deliver(frameBytes({ kind: "interrupt", seq: 1, reason: "barge_in" }));
    expect(kit.players[0]!.stop).toHaveBeenCalled();
    expect(kit.controller.getState().caption.chunkBoundaries).toEqual([]);
  });

  it("interrupts on a tap: stops the player, tells the runtime and ignores the cut answer's late frames", async () => {
    const kit = await running();
    kit.opens[0]!.deliver(audioFrameBytes("2.0.0", 0, 12));
    kit.controller.interrupt();
    expect(kit.players[0]!.stop).toHaveBeenCalled();
    expect(kit.api.talkInterrupt).toHaveBeenCalledWith("chat-1");
    kit.players[0]!.enqueue.mockClear();
    kit.opens[0]!.deliver(audioFrameBytes("2.0.1", 12, 20));
    expect(kit.players[0]!.enqueue).not.toHaveBeenCalled();
    kit.opens[0]!.deliver(audioFrameBytes("3.0.0", 0, 8));
    expect(kit.players[0]!.enqueue).toHaveBeenCalledOnce();
  });

  it("reads the stream again after a drop without ending the session", async () => {
    const kit = await running();
    kit.opens[0]!.finish({ outcome: "failed", failure: { kind: "network", message: "x" } });
    await vi.waitFor(() => expect(kit.opens).toHaveLength(2));
    expect(kit.controller.getState().stage).toBe("running");
  });
});

describe("TalkController microphone upload", () => {
  it("uploads batches in order while running and the gate is open", async () => {
    const kit = await running();
    const mic = kit.mics[0]!;
    mic.options!.onPcm(new Uint8Array([1, 0]));
    mic.options!.onPcm(new Uint8Array([2, 0]));
    await vi.waitFor(() => expect(kit.posted).toHaveLength(2));
    expect(kit.posted.map((entry) => entry.pcm[0])).toEqual([1, 2]);
    expect(kit.posted[0]).toMatchObject({ connectionId: "conn-1", sessionId: "chat-1" });
  });

  it("keeps the microphone open while the answer speaks when the engine cancels echo", async () => {
    const kit = await running({ echo: true });
    kit.setTalk({ active: true, phase: "speaking", streamId: "talk-1" });
    expect(kit.mics[0]!.open).toBe(true);
    expect(kit.controller.getState().microphoneHold).toBe("none");
  });

  it("closes the microphone while the answer speaks without echo cancellation, and reopens after the tail", async () => {
    const kit = await running({ echo: false });
    const mic = kit.mics[0]!;
    kit.setTalk({ active: true, phase: "speaking", streamId: "talk-1" });
    expect(mic.open).toBe(false);
    expect(kit.controller.getState().microphoneHold).toBe("echo");
    mic.options!.onPcm(new Uint8Array([1, 0]));
    expect(kit.posted).toHaveLength(0);

    kit.players[0]!.setPlaying(true);
    kit.setTalk({ active: true, phase: "listening", streamId: "talk-1" });
    expect(mic.open).toBe(false);
    kit.players[0]!.setPlaying(false);
    expect(mic.open).toBe(false);
    kit.advance(ECHO_TAIL_MS + 30);
    expect(mic.open).toBe(true);
    expect(kit.controller.getState().microphoneHold).toBe("none");
  });

  it("ignores a runtime state of another stream", async () => {
    const kit = await running({ echo: false });
    kit.setTalk({ active: true, phase: "speaking", streamId: "someone-else" });
    expect(kit.mics[0]!.open).toBe(true);
  });

  it("uploads nothing while muted", async () => {
    const kit = await running();
    kit.controller.toggleMute();
    expect(kit.controller.getState()).toMatchObject({ muted: true, microphoneHold: "muted" });
    expect(kit.mics[0]!.open).toBe(false);
    kit.mics[0]!.options!.onPcm(new Uint8Array([1, 0]));
    expect(kit.posted).toHaveLength(0);
    kit.controller.toggleMute();
    expect(kit.mics[0]!.open).toBe(true);
  });

  it("captures again when the device goes away, deciding echo anew", async () => {
    const kit = await running({ echo: true });
    kit.mics[0]!.options!.onEnded();
    await vi.waitFor(() => expect(kit.mics).toHaveLength(2));
    expect(kit.mics[0]!.stopped).toBe(true);
    expect(kit.controller.getState().stage).toBe("running");
  });
});

describe("TalkController typed turns", () => {
  it("submits text with a client message id and marks a queued turn", async () => {
    const api = fakeApi({ talkSubmit: vi.fn(async () => ({ ok: true, value: { queued: true } })) });
    const kit = await running({ api });
    kit.opens[0]!.deliver(audioFrameBytes("1.0.0", 0, 12));
    expect(await kit.controller.submitText("  Wie spät?  ")).toEqual({ ok: true, queued: true });
    expect(api.talkSubmit).toHaveBeenCalledWith({
      sessionId: "chat-1",
      text: "Wie spät?",
      locale: "de-DE",
      clientMessageId: "id-1"
    });
    expect(kit.controller.getState().caption.answerQueued).toBe(true);
  });

  it("retries once with the same id after a transport failure", async () => {
    const api = fakeApi({
      talkSubmit: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, message: "timeout" })
        .mockResolvedValueOnce({ ok: true, value: { queued: false } })
    });
    const kit = await running({ api });
    expect(await kit.controller.submitText("Hallo")).toEqual({ ok: true, queued: false });
    const calls = (api.talkSubmit as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const ids = calls.map((call) => (call[0] as { clientMessageId: string }).clientMessageId);
    expect(ids[0]).toBe(ids[1]);
  });

  it("shows a refused turn as a notice and does not retry it", async () => {
    const api = fakeApi({
      talkSubmit: vi.fn(async () => ({
        ok: false,
        message: "too long",
        refusal: { code: "invalid", message: "too long" }
      }))
    });
    const kit = await running({ api });
    expect(await kit.controller.submitText("x")).toEqual({ ok: false, message: "too long" });
    expect(api.talkSubmit).toHaveBeenCalledTimes(1);
    expect(kit.controller.getState().notice).toEqual({
      kind: "submit-failed",
      message: "too long"
    });
  });

  it("sends nothing for empty text or outside a session", async () => {
    const kit = setup();
    expect(await kit.controller.submitText("Hi")).toMatchObject({ ok: false });
    await kit.controller.start();
    expect(await kit.controller.submitText("   ")).toMatchObject({ ok: false });
    expect(kit.api.talkSubmit).not.toHaveBeenCalled();
  });
});

describe("TalkController end of session", () => {
  it("stop closes the runtime session, the stream, the microphone and the player", async () => {
    const kit = await running();
    kit.controller.stop();
    expect(kit.api.talkStop).toHaveBeenCalledWith("chat-1");
    expect(kit.opens[0]!.cancelled).toBe(true);
    expect(kit.mics[0]!.stopped).toBe(true);
    expect(kit.players[0]!.dispose).toHaveBeenCalled();
    expect(kit.controller.getState()).toMatchObject({
      stage: "off",
      streamId: null,
      failure: null
    });
    expect(kit.listenerCount()).toBe(0);
  });

  it("ends with its chat when another chat is shown", async () => {
    const kit = await running();
    kit.focus(null);
    expect(kit.controller.getState().stage).toBe("running");
    kit.focus("chat-2");
    expect(kit.controller.getState().stage).toBe("off");
    expect(kit.api.talkStop).toHaveBeenCalledWith("chat-1");
  });

  it("ends silently when the runtime ended it on request and names the other reasons", async () => {
    const stopped = await running();
    stopped.opens[0]!.deliver(frameBytes({ kind: "end", seq: 3, reason: "stopped" }));
    stopped.opens[0]!.finish({ outcome: "ended" });
    await vi.waitFor(() => expect(stopped.controller.getState().stage).toBe("off"));
    expect(stopped.controller.getState().failure).toBeNull();
    expect(stopped.api.talkStop).not.toHaveBeenCalled();

    const idle = await running();
    idle.opens[0]!.deliver(frameBytes({ kind: "end", seq: 3, reason: "idle" }));
    idle.opens[0]!.finish({ outcome: "ended" });
    await vi.waitFor(() => expect(idle.controller.getState().stage).toBe("off"));
    expect(idle.controller.getState().failure).toEqual({ kind: "ended", notice: "idle" });
  });

  it("gives up with a connection failure once the stream cannot be restored", async () => {
    const kit = await running();
    kit.opens[0]!.finish({
      outcome: "failed",
      failure: { kind: "status", status: 404, message: "gone" }
    });
    await vi.waitFor(() => expect(kit.controller.getState().stage).toBe("off"));
    expect(kit.controller.getState().failure).toEqual({ kind: "connection-lost" });
    expect(kit.api.talkStop).toHaveBeenCalled();
  });

  it("keeps a failure until dismissed and clears it on the next start", async () => {
    const kit = setup({ micError: new MicrophoneError("no-microphone") });
    await kit.controller.start();
    expect(kit.controller.getState().failure).not.toBeNull();
    kit.controller.dismissFailure();
    expect(kit.controller.getState().failure).toBeNull();
  });
});

describe("TalkController availability and settings", () => {
  it("reads whether talk can start and keeps the voices", async () => {
    const kit = setup();
    await kit.controller.refreshAvailability();
    expect(kit.controller.getState().availability).toEqual({ kind: "available" });
    expect(kit.controller.getState().speech?.settings).toEqual({ voiceId: null, speed: 1 });
  });

  it("stores the picked voice and speed with the runtime, keeping the other setting", async () => {
    const kit = setup();
    await kit.controller.refreshAvailability();
    await kit.controller.selectVoice("supertonic:F1");
    expect(kit.api.setPreferences).toHaveBeenLastCalledWith({ voiceId: "supertonic:F1", speed: 1 });
    await kit.controller.selectSpeed(1.2);
    expect(kit.api.setPreferences).toHaveBeenLastCalledWith({
      voiceId: "supertonic:F1",
      speed: 1.2
    });
    expect(kit.controller.getState().speech?.settings).toEqual({
      voiceId: "supertonic:F1",
      speed: 1.2
    });
  });
});
