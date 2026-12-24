import { describe, expect, it } from "vitest";
import { AgentStore } from "../agent/store/agent-store.js";
import { createSpeechHost } from "./speech-host.js";
import type { SpeechSynthesizer } from "./speech-types.js";
import { createSpeechFrameDecoder, floatToS16le } from "./speech-wire.js";
import type { TalkSessionPorts } from "./talk/talk-types.js";
import type { VadPort } from "./talk/talk-vad.js";

const synthesizer: SpeechSynthesizer = {
  async synthesize(request, onChunk) {
    onChunk({ samples: new Float32Array(8), sampleRate: 24_000 });
    return {
      status: "done",
      engine: "supertonic",
      sampleRate: 24_000,
      samples: request.text.length
    };
  },
  availability: () => ({
    supertonic: { available: true, modelDir: "/m/supertonic" },
    "kokoro-zh": { available: false, modelDir: null }
  }),
  prewarm: async () => {},
  dispose: async () => {}
};

describe("speech host", () => {
  it("reads a message aloud on a stream that ends with `done`", async () => {
    const host = createSpeechHost({ synthesizer });
    const { streamId } = host.readAloud({
      sessionId: "chat-1",
      text: "# Plan\n\nWe meet at noon. Bring the maps.",
      lang: "en",
      messageId: "m1"
    });
    const stream = host.streams.get(streamId);
    const frames: ReturnType<ReturnType<typeof createSpeechFrameDecoder>["push"]> = [];
    const decoder = createSpeechFrameDecoder();
    await new Promise<void>((resolve) => {
      stream?.attach({
        write: (bytes) => {
          frames.push(...decoder.push(bytes));
          return true;
        },
        end: resolve,
        onDrain: () => {}
      });
    });
    const kinds = frames.map((frame) => frame.header.kind);
    expect(kinds.at(-1)).toBe("end");
    expect(kinds).toContain("audio");
    expect(frames.find((frame) => frame.header.kind === "audio")?.header).toMatchObject({
      messageId: "m1"
    });
  });

  it("starts one talk session per conversation and replaces a running one", () => {
    const host = createSpeechHost({ synthesizer });
    const ports = (sessionId: string): TalkSessionPorts => ({
      sessionId,
      store: new AgentStore({ sessionId }),
      synthesizer,
      streams: host.streams,
      submit: async () => ({ success: true }),
      cancelRun: () => {},
      cutHistory: () => {},
      persist: () => {},
      settings: () => ({})
    });
    const first = host.startTalk(ports("a"), { locale: "en", output: "text" });
    host.startTalk(ports("b"), { locale: "en", output: "text" });
    expect(host.talk("a")).toBe(first);
    const again = host.startTalk(ports("a"), { locale: "de", output: "text" });
    expect(again).not.toBe(first);
    expect(host.streams.get(first.streamId)?.isClosed).toBe(true);
    host.stopTalk("a");
    expect(host.talk("a")).toBeUndefined();
    expect(host.talk("b")).toBeDefined();
  });

  it("loads every engine when a talk session opens", () => {
    const warmed: string[] = [];
    const host = createSpeechHost({
      synthesizer: { ...synthesizer, prewarm: async (engine) => void warmed.push(engine) }
    });
    host.startTalk(
      {
        sessionId: "chat-1",
        store: new AgentStore({ sessionId: "chat-1" }),
        synthesizer,
        streams: host.streams,
        submit: async () => ({ success: true }),
        cancelRun: () => {},
        cutHistory: () => {},
        persist: () => {},
        settings: () => ({})
      },
      { locale: "en", output: "text" }
    );
    expect(warmed).toEqual(["supertonic", "kokoro-zh"]);
  });

  it("routes microphone audio through the VAD into the talk session", async () => {
    let transcribed = 0;
    const submitted: string[] = [];
    const segments: Float32Array[] = [new Float32Array(16_000)];
    const vad: VadPort = {
      accept: () => {},
      speaking: () => false,
      takeSegments: () => segments.splice(0),
      flush: () => {}
    };
    const host = createSpeechHost({
      synthesizer,
      createVad: async () => ({ status: "ready", vad }),
      transcribe: async () => {
        transcribed += 1;
        return { text: "Guten Morgen", locale: "de" };
      }
    });
    host.startTalk(
      {
        sessionId: "chat-1",
        store: new AgentStore({ sessionId: "chat-1" }),
        synthesizer,
        streams: host.streams,
        submit: async (text) => {
          submitted.push(text);
          return { success: true };
        },
        cancelRun: () => {},
        cutHistory: () => {},
        persist: () => {},
        settings: () => ({})
      },
      { locale: "de", output: "audio" }
    );
    expect(await host.feedAudio("chat-1", floatToS16le(new Float32Array(1600)))).toEqual({
      accepted: true
    });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(transcribed).toBe(1);
    expect(submitted).toEqual(["Guten Morgen"]);
  });

  it("says why audio is refused without a talk session or a recognizer", async () => {
    const host = createSpeechHost({
      synthesizer,
      createVad: async () => ({ status: "unavailable", detail: "no model" })
    });
    expect(await host.feedAudio("nobody", Buffer.alloc(320))).toEqual({
      accepted: false,
      reason: "no talk session"
    });
    host.startTalk(
      {
        sessionId: "chat-1",
        store: new AgentStore({ sessionId: "chat-1" }),
        synthesizer,
        streams: host.streams,
        submit: async () => ({ success: true }),
        cancelRun: () => {},
        cutHistory: () => {},
        persist: () => {},
        settings: () => ({})
      },
      { locale: "en", output: "audio" }
    );
    expect(await host.feedAudio("chat-1", Buffer.alloc(320))).toEqual({
      accepted: false,
      reason: "recognition_unavailable"
    });
  });

  it("ends the talk session when its stream is cancelled", () => {
    const host = createSpeechHost({ synthesizer });
    const store = new AgentStore({ sessionId: "chat-1" });
    const session = host.startTalk(
      {
        sessionId: "chat-1",
        store,
        synthesizer,
        streams: host.streams,
        submit: async () => ({ success: true }),
        cancelRun: () => {},
        cutHistory: () => {},
        persist: () => {},
        settings: () => ({})
      },
      { locale: "en", output: "text" }
    );

    host.streams.get(session.streamId)?.cancel("client_disconnected");

    expect(host.talk("chat-1")).toBeUndefined();
    expect(store.getState().talk).toBeNull();
  });
});
