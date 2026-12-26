import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStore } from "../../agent/store/agent-store.js";
import type { ComposerQueueState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { createSpeechStreamRegistry } from "../speech-stream-registry.js";
import type { SpeechSynthesizer, SynthesisRequest } from "../speech-types.js";
import { createSpeechFrameDecoder, type SpeechFrame } from "../speech-wire.js";
import { FILLER_AFTER_MS } from "./talk-cues.js";
import { createTalkSession, talkStatusOf } from "./talk-session.js";
import type { TalkSession, TalkSessionPorts } from "./talk-types.js";

const REPLY =
  "The ferry leaves at nine. Bring a coat, it gets windy on deck. Tickets are on board.";

function fakeSynthesizer(requests: SynthesisRequest[]): SpeechSynthesizer {
  return {
    async synthesize(request, onChunk) {
      requests.push(request);
      onChunk({ samples: Float32Array.from([0, 0.25, -0.25, 0.5]), sampleRate: 24_000 });
      return { status: "done", engine: "supertonic", sampleRate: 24_000, samples: 4 };
    },
    availability: () => ({
      supertonic: { available: true, modelDir: "/models/supertonic" },
      "kokoro-zh": { available: true, modelDir: "/models/kokoro-zh" }
    }),
    prewarm: async () => {},
    dispose: async () => {}
  };
}

interface SetupOptions {
  synthesizer?: SpeechSynthesizer;
  submit?: TalkSessionPorts["submit"];
  /** Whether Stop ends the run at once (the default) or leaves it for the test to end. */
  cancelEndsRun?: boolean;
}

function setup(output: "audio" | "text" = "audio", options: SetupOptions = {}) {
  const store = new AgentStore({ sessionId: "chat-1" });
  const requests: SynthesisRequest[] = [];
  const calls = {
    submitted: [] as string[],
    cancelled: 0,
    cut: [] as Array<[string, string]>,
    persisted: 0
  };
  const streams = createSpeechStreamRegistry();
  const ports: TalkSessionPorts = {
    sessionId: "chat-1",
    store,
    synthesizer: options.synthesizer ?? fakeSynthesizer(requests),
    streams,
    submit:
      options.submit ??
      (async (text) => {
        calls.submitted.push(text);
        return { success: true };
      }),
    cancelRun: () => {
      calls.cancelled++;
      if (options.cancelEndsRun === false) return;
      store.setState((prev) => ({ ...prev, generating: false, streamingText: null }));
    },
    cutHistory: (original, kept) => calls.cut.push([original, kept]),
    persist: () => calls.persisted++,
    settings: () => ({ speed: 1.1 })
  };
  const session = createTalkSession(ports, { locale: "en", output });
  const frames: SpeechFrame[] = [];
  const decoder = createSpeechFrameDecoder();
  streams.get(session.streamId)?.attach({
    write: (bytes) => {
      frames.push(...decoder.push(bytes));
      return true;
    },
    end: () => {},
    onDrain: () => {}
  });
  return { store, session, requests, calls, frames, streams };
}

const assistant = (text: string): StoreMessage => ({
  id: "a1",
  order: 1,
  role: "assistant",
  text,
  createdAt: 0
});

function runTurn(store: AgentStore, session: TalkSession): void {
  void session.submit("When does the ferry leave?", "en");
  store.setState((prev) => ({ ...prev, generating: true }));
}

/** What the composer holds for a follow-up admitted behind a running run. */
const waiting = [
  { id: "q1", text: "And the return?", queuedAt: 0, steerable: false }
] satisfies ComposerQueueState[];

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("talk session", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("publishes the being's state through the conversation's store", () => {
    const { store, session } = setup();
    expect(store.getState().talk).toMatchObject({
      active: true,
      phase: "listening",
      locale: "en",
      output: "audio",
      streamId: session.streamId
    });
  });

  it("speaks the streamed answer chunk by chunk and listens again once it was played", async () => {
    const { store, session, frames, calls } = setup();
    runTurn(store, session);
    expect(calls.submitted).toEqual(["When does the ferry leave?"]);
    expect(store.getState().talk).toMatchObject({
      phase: "thinking",
      lastUserText: "When does the ferry leave?"
    });
    for (let at = 0; at < REPLY.length; at += 12) {
      const text = REPLY.slice(0, at + 12);
      store.setState((prev) => ({ ...prev, streamingText: text }));
      await flush();
    }
    store.setState((prev) => ({
      ...prev,
      messages: [assistant(REPLY)],
      streamingText: null,
      generating: false
    }));
    await flush();
    const audio = frames.filter((frame) => frame.header.kind === "audio");
    const chunkIds = [
      ...new Set(audio.map((frame) => (frame.header as { chunkId: string }).chunkId))
    ];
    expect(chunkIds.length).toBeGreaterThanOrEqual(2);
    expect(store.getState().talk?.phase).toBe("speaking");
    expect(audio.some((frame) => frame.payload.length > 0)).toBe(true);
    expect(
      audio.filter((frame) => (frame.header as { endOfChunk?: boolean }).endOfChunk).length
    ).toBe(chunkIds.length);
    for (const id of chunkIds) session.played(id);
    expect(store.getState().talk?.phase).toBe("listening");
  });

  it("announces chunks without synthesizing in text mode", async () => {
    const { store, session, frames, requests } = setup("text");
    runTurn(store, session);
    store.setState((prev) => ({ ...prev, streamingText: REPLY }));
    store.setState((prev) => ({ ...prev, streamingText: null, generating: false }));
    await flush();
    const chunks = frames.filter((frame) => frame.header.kind === "chunk");
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.header).toMatchObject({ text: "The ferry leaves at nine.", lang: "en" });
    expect(requests).toEqual([]);
  });

  it("speaks the reply in the language of the latest user turn", async () => {
    const { store, session, requests, frames } = setup();
    void session.submit("Wann fährt die Fähre?", "de");
    store.setState((prev) => ({
      ...prev,
      generating: true,
      streamingText: "Um neun Uhr. Bis dann."
    }));
    store.setState((prev) => ({ ...prev, streamingText: null, generating: false }));
    await flush();
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((request) => request.lang === "de")).toBe(true);
    // The pace is the client's playback rate, never the engine's.
    const audio = frames.filter((frame) => frame.header.kind === "audio");
    expect(audio.length).toBeGreaterThan(0);
    expect(audio.every((frame) => (frame.header as { rate?: number }).rate === 1.1)).toBe(true);
  });

  it("shows what a silent run does while a tool runs", () => {
    const { store, session } = setup();
    runTurn(store, session);
    store.setState((prev) => ({
      ...prev,
      liveTurnPresentation: {
        turnId: "t",
        startedAt: 0,
        steps: [
          {
            id: "s",
            kind: "tool",
            phase: "running",
            title: "Checking the timetable",
            icon: "web"
          }
        ] as never
      }
    }));
    expect(store.getState().talk?.status).toBe("Checking the timetable");
    expect(store.getState().talk?.statusIcon).toBe("web");
    expect(talkStatusOf(store.getState())).toBe("Checking the timetable");
    store.setState((prev) => ({ ...prev, streamingText: "Found it." }));
    expect(store.getState().talk?.status).toBeUndefined();
  });

  describe("the voice's own sentences", () => {
    const runningStep = (icon: string) => ({
      turnId: "t",
      startedAt: 0,
      steps: [{ id: "s", kind: "tool", phase: "running", title: "Step", icon }] as never
    });
    const spokenTexts = (frames: SpeechFrame[]) =>
      frames
        .filter((frame) => frame.header.kind === "chunk")
        .map((frame) => (frame.header as unknown as { text: string }).text);

    it("says one status sentence when a tool starts before anything was spoken", () => {
      const { store, session, frames } = setup("text");
      void session.submit("Look it up", "de");
      store.setState((prev) => ({ ...prev, generating: true }));
      store.setState((prev) => ({ ...prev, liveTurnPresentation: runningStep("web") }));
      store.setState((prev) => ({ ...prev, liveTurnPresentation: runningStep("read") }));
      expect(spokenTexts(frames)).toEqual(["Ich schaue kurz im Netz nach."]);
      expect(store.getState().messages).toEqual([]);
    });

    it("stays silent about a tool once the answer has started", () => {
      const { store, session, frames } = setup("text");
      runTurn(store, session);
      store.setState((prev) => ({ ...prev, streamingText: "The ferry leaves at nine. " }));
      store.setState((prev) => ({
        ...prev,
        streamingText: null,
        liveTurnPresentation: runningStep("web")
      }));
      expect(spokenTexts(frames)).toEqual(["The ferry leaves at nine."]);
    });

    it("says a filler once when no sound came in time, and none after a status sentence", () => {
      const { store, session, frames } = setup("text");
      runTurn(store, session);
      vi.advanceTimersByTime(FILLER_AFTER_MS - 1);
      expect(spokenTexts(frames)).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(spokenTexts(frames)).toEqual(["One moment."]);
      store.setState((prev) => ({ ...prev, liveTurnPresentation: runningStep("web") }));
      expect(spokenTexts(frames)).toEqual(["One moment."]);
    });

    it("keeps the filler back when a tool status was spoken first", () => {
      const { store, session, frames } = setup("text");
      runTurn(store, session);
      store.setState((prev) => ({ ...prev, liveTurnPresentation: runningStep("search") }));
      vi.advanceTimersByTime(FILLER_AFTER_MS * 2);
      expect(spokenTexts(frames)).toEqual(["I'm searching for it."]);
    });

    it("returns to thinking after the sentence was played and leaves the heard mark alone", () => {
      const { store, session, frames } = setup("text");
      runTurn(store, session);
      vi.advanceTimersByTime(FILLER_AFTER_MS);
      expect(store.getState().talk?.phase).toBe("speaking");
      const id = (
        frames.find((frame) => frame.header.kind === "chunk")?.header as unknown as {
          chunkId: string;
        }
      ).chunkId;
      expect(session.played(id)).toBe(true);
      expect(store.getState().talk?.phase).toBe("thinking");
    });
  });

  describe("a chunk that gives no audio", () => {
    const audioOf = (frames: SpeechFrame[]) =>
      frames.filter((frame) => frame.header.kind === "audio");

    /** Fails the first request, speaks the rest. */
    function failingFirst(outcome: "failed" | "empty"): SpeechSynthesizer {
      let calls = 0;
      const base = fakeSynthesizer([]);
      return {
        ...base,
        async synthesize(request, onChunk, signal) {
          if (calls++ > 0) return base.synthesize(request, onChunk, signal);
          return outcome === "failed"
            ? { status: "failed", engine: "supertonic", message: "boom" }
            : { status: "done", engine: "supertonic", sampleRate: 0, samples: 0 };
        }
      };
    }

    for (const outcome of ["failed", "empty"] as const) {
      it(`is skipped (${outcome}): the stream stays open, later chunks speak, the heard mark stays put`, async () => {
        const rig = setup("audio", { synthesizer: failingFirst(outcome) });
        runTurn(rig.store, rig.session);
        rig.store.setState((prev) => ({ ...prev, streamingText: REPLY }));
        rig.store.setState((prev) => ({
          ...prev,
          messages: [assistant(REPLY)],
          streamingText: null,
          generating: false
        }));
        await flush();
        expect(rig.streams.get(rig.session.streamId)?.isClosed).toBe(false);
        const ids = [
          ...new Set(audioOf(rig.frames).map((f) => (f.header as { chunkId: string }).chunkId))
        ];
        expect(ids.length).toBeGreaterThanOrEqual(1);
        expect(ids).not.toContain("1.0.0");
        expect(rig.store.getState().talk?.phase).toBe("speaking");
        for (const id of ids) rig.session.played(id);
        expect(rig.store.getState().talk?.phase).toBe("listening");
      });
    }

    it("returns to listening when every chunk of the turn was skipped, without a heard answer", async () => {
      const allFail: SpeechSynthesizer = {
        ...fakeSynthesizer([]),
        synthesize: async () => ({
          status: "unavailable",
          engine: "kokoro-zh",
          reason: "models_missing",
          detail: "no models"
        })
      };
      const rig = setup("audio", { synthesizer: allFail });
      runTurn(rig.store, rig.session);
      rig.store.setState((prev) => ({ ...prev, streamingText: "你好，今天天气很好。" }));
      rig.store.setState((prev) => ({
        ...prev,
        messages: [assistant("你好，今天天气很好。")],
        streamingText: null,
        generating: false
      }));
      await flush();
      expect(rig.store.getState().talk?.phase).toBe("listening");
      await rig.session.interrupt("barge_in");
      expect(rig.calls.cut).toEqual([]);
    });
  });

  describe("a submit while a run is still generating", () => {
    const queuedSubmit = (submitted: string[]): TalkSessionPorts["submit"] => {
      let first = true;
      return async (text) => {
        submitted.push(text);
        const queued = !first;
        first = false;
        return queued ? { success: true, queued: true } : { success: true };
      };
    };

    it("leaves the running turn alone and begins its own when its run starts", async () => {
      const submitted: string[] = [];
      const rig = setup("text", { submit: queuedSubmit(submitted) });
      const spoken = () =>
        rig.frames
          .filter((frame) => frame.header.kind === "chunk")
          .map((frame) => frame.header as unknown as { chunkId: string; text: string });
      runTurn(rig.store, rig.session);
      rig.store.setState((prev) => ({ ...prev, streamingText: "The ferry leaves at nine. Bring" }));
      expect(spoken().map((chunk) => chunk.chunkId)).toEqual(["1.0.0"]);

      const result = await rig.session.submit("And the return?", "en");
      expect(result).toMatchObject({ success: true, queued: true });
      rig.store.setState((prev) => ({ ...prev, composerQueue: waiting }));
      expect(rig.store.getState().talk).toMatchObject({
        lastUserText: "When does the ferry leave?",
        phase: "speaking"
      });
      rig.store.setState((prev) => ({
        ...prev,
        streamingText: "The ferry leaves at nine. Bring a coat."
      }));
      rig.store.setState((prev) => ({ ...prev, streamingText: null, generating: false }));
      expect(spoken().map((chunk) => chunk.text)).toEqual([
        "The ferry leaves at nine.",
        "Bring a coat."
      ]);
      expect(spoken().map((chunk) => chunk.chunkId)).toEqual(["1.0.0", "1.0.1"]);
      rig.store.setState((prev) => ({ ...prev, composerQueue: [], generating: true }));
      expect(rig.store.getState().talk).toMatchObject({
        lastUserText: "And the return?",
        phase: "thinking"
      });
      rig.store.setState((prev) => ({ ...prev, streamingText: "Back at five." }));
      rig.store.setState((prev) => ({ ...prev, streamingText: null, generating: false }));
      expect(spoken().map((chunk) => chunk.chunkId)).toEqual(["1.0.0", "1.0.1", "2.0.0"]);
    });

    it("drops the waiting turn when no follow-up run starts", async () => {
      const submitted: string[] = [];
      const rig = setup("text", { submit: queuedSubmit(submitted) });
      runTurn(rig.store, rig.session);
      await rig.session.submit("And the return?", "en");
      rig.store.setState((prev) => ({ ...prev, generating: false, composerQueue: [] }));
      rig.store.setState((prev) => ({ ...prev, generating: true }));
      expect(rig.store.getState().talk?.lastUserText).toBe("When does the ferry leave?");
    });

    it("passes the client message id on and does not begin a turn for a duplicate", async () => {
      const ids: Array<string | undefined> = [];
      const rig = setup("text", {
        submit: async (_text, clientMessageId) => {
          ids.push(clientMessageId);
          return { success: true, duplicate: true };
        }
      });
      await rig.session.submit("Hello there", "en", "m-1");
      expect(ids).toEqual(["m-1"]);
      expect(rig.store.getState().talk?.phase).toBe("listening");
    });
  });

  describe("barge-in", () => {
    async function speakTwoChunks() {
      const rig = setup();
      runTurn(rig.store, rig.session);
      rig.store.setState((prev) => ({ ...prev, streamingText: REPLY }));
      await flush();
      rig.store.setState((prev) => ({ ...prev, messages: [assistant(REPLY)] }));
      const ids = [
        ...new Set(
          rig.frames
            .filter((frame) => frame.header.kind === "audio")
            .map((frame) => (frame.header as { chunkId: string }).chunkId)
        )
      ];
      return { ...rig, ids };
    }

    it("stops the run and cuts the stored answer to the last chunk the client played", async () => {
      const rig = await speakTwoChunks();
      rig.session.played(rig.ids[0] as string);
      await rig.session.interrupt("barge_in");
      expect(rig.calls.cancelled).toBe(1);
      expect(rig.frames.some((frame) => frame.header.kind === "interrupt")).toBe(true);
      const stored = rig.store.getState().messages[0];
      expect(stored?.text).toBe("The ferry leaves at nine.");
      expect(rig.calls.cut).toEqual([[REPLY, "The ferry leaves at nine."]]);
      expect(rig.calls.persisted).toBe(1);
      expect(rig.store.getState().talk).toMatchObject({
        phase: "interrupted",
        interruptedMessageId: "a1"
      });
      vi.advanceTimersByTime(800);
      expect(rig.store.getState().talk?.phase).toBe("listening");
    });

    it("keeps the turn and marks it when nothing was played", async () => {
      const rig = await speakTwoChunks();
      await rig.session.interrupt("barge_in");
      expect(rig.store.getState().messages[0]?.text).toBe(REPLY);
      expect(rig.calls.cut).toEqual([]);
      expect(rig.store.getState().talk?.interruptedMessageId).toBe("a1");
    });

    it("does not speak the rest of a cancelled answer", async () => {
      const rig = await speakTwoChunks();
      const before = rig.requests.length;
      await rig.session.interrupt("barge_in");
      rig.store.setState((prev) => ({ ...prev, streamingText: REPLY + " One more sentence." }));
      rig.store.setState((prev) => ({ ...prev, streamingText: null }));
      await flush();
      expect(rig.requests.length).toBe(before);
    });

    it("does not stomp a turn a submit started while the cancelled run settled", async () => {
      const rig = setup("audio", {
        cancelEndsRun: false,
        submit: async () => ({ success: true, queued: true })
      });
      runTurn(rig.store, rig.session);
      rig.store.setState((prev) => ({ ...prev, streamingText: REPLY }));
      const interrupted = rig.session.interrupt("barge_in");
      await rig.session.submit("Never mind, when is the next one?", "en");
      rig.store.setState((prev) => ({ ...prev, composerQueue: waiting }));
      rig.store.setState((prev) => ({ ...prev, generating: false, streamingText: null }));
      await interrupted;
      vi.advanceTimersByTime(800);
      expect(rig.store.getState().talk?.phase).not.toBe("listening");
      rig.store.setState((prev) => ({ ...prev, generating: true }));
      expect(rig.store.getState().talk).toMatchObject({
        phase: "thinking",
        lastUserText: "Never mind, when is the next one?"
      });
      vi.advanceTimersByTime(FILLER_AFTER_MS);
      await flush();
      const cue = rig.requests.at(-1);
      expect(cue?.text).toBe("One moment.");
    });

    it("ignores an interrupt while it only listens", async () => {
      const rig = setup();
      await rig.session.interrupt("barge_in");
      expect(rig.calls.cancelled).toBe(0);
    });
  });

  it("stop ends the stream and clears the state", () => {
    const { store, session, streams } = setup();
    const stream = streams.get(session.streamId);
    session.stop();
    expect(store.getState().talk).toBeNull();
    expect(stream?.endedWith).toBe("stopped");
  });

  it("refuses an empty turn", async () => {
    const { session, calls } = setup();
    expect(await session.submit("   ", "en")).toMatchObject({ success: false });
    expect(calls.submitted).toEqual([]);
  });
});
