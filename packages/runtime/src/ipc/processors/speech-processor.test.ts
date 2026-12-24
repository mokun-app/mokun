import { describe, expect, it, vi } from "vitest";
import { AgentStore } from "../../agent/store/agent-store.js";
import type { AppSettings } from "../../settings/app-settings.js";
import { createSpeechFrameDecoder } from "../../speech/speech-wire.js";
import { createSpeechHost } from "../../speech/speech-host.js";
import { SPEECH_TERMS_VERSION } from "../../speech/speech-terms.js";
import type { SpeechSynthesizer } from "../../speech/speech-types.js";
import { assertIpcMethodAuthorized } from "../method-risk-map.js";
import { assertIpcMethodParams } from "../parameter-validation.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleSpeechAction } from "./speech-processor.js";

const synthesizer: SpeechSynthesizer = {
  async synthesize(request, onChunk) {
    onChunk({ samples: new Float32Array(4), sampleRate: 24_000 });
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

function rig(settings: Partial<AppSettings> = {}) {
  let stored: Partial<AppSettings> = { provider: "openai", ...settings };
  const sendComposer = vi.fn(async () => {});
  const cancel = vi.fn();
  const enqueueComposerFollowUp = vi.fn();
  const admitted: string[] = [];
  const composerAdmissions = {
    admitOnce: async (id: string, send: () => Promise<unknown>) => {
      admitted.push(id);
      return { duplicate: false, result: await send() };
    }
  };
  const deps = {
    store: new AgentStore({ sessionId: "chat-1" }),
    agentController: {
      cancel,
      sendComposer,
      enqueueComposerFollowUp,
      composerAdmissions,
      cutAssistantTextInHistory: vi.fn()
    },
    getSettings: () => stored,
    changeSettings: vi.fn(async (change: (current: AppSettings) => AppSettings) => {
      stored = change(stored as AppSettings);
    }),
    persistSession: vi.fn(),
    speech: createSpeechHost({ synthesizer })
  } as unknown as IpcServerDeps;
  const call = async (method: string, params?: unknown) => {
    const outcome = await handleSpeechAction({ deps, broadcastState: () => {} }, method, params);
    if (!outcome.handled) throw new Error("not handled");
    return outcome.result as Record<string, unknown>;
  };
  return {
    deps,
    call,
    cancel,
    sendComposer,
    admitted,
    enqueueComposerFollowUp,
    settings: () => stored
  };
}

describe("speech processor", () => {
  it("ignores methods of other domains", async () => {
    const { deps } = rig();
    expect(await handleSpeechAction({ deps, broadcastState: () => {} }, "sendMessage", {})).toEqual(
      { handled: false }
    );
  });

  it("reports engines, voices, settings and the terms in the requested language", async () => {
    const { call } = rig({ speechVoiceId: "supertonic:M2", speechSpeed: 1.2 });
    const status = await call("speechStatus", { locale: "de-CH" });
    expect(status).toMatchObject({
      success: true,
      engines: { supertonic: { available: true }, "kokoro-zh": { available: false } },
      settings: { voiceId: "supertonic:M2", speed: 1.2 },
      terms: { version: SPEECH_TERMS_VERSION, accepted: false, locale: "de" }
    });
    expect((status.voices as unknown[]).length).toBeGreaterThan(100);
    expect(JSON.stringify(status)).not.toContain("/m/supertonic");
    const english = await call("speechStatus");
    expect((english.terms as { title: string }).title).toBe("Terms for bundled models");
  });

  it("reports whether a recording can be dictated, apart from talk-mode recognition", async () => {
    const { call, deps } = rig();
    const host = deps.speech as NonNullable<IpcServerDeps["speech"]>;
    host.dictationAvailable = () => true;
    host.recognitionAvailable = () => false;
    expect(await call("speechStatus")).toMatchObject({
      recognition: { available: false },
      dictation: { available: true }
    });
  });

  it("gates read-aloud and talk on the accepted terms, then lets them through", async () => {
    const { call, settings } = rig();
    expect(await call("speechSynthesize", { text: "Hello there." })).toMatchObject({
      success: false,
      code: "terms_required"
    });
    expect(await call("talkStart", { locale: "en", output: "audio" })).toMatchObject({
      code: "terms_required"
    });
    expect(await call("speechAcceptTerms", { version: 99 })).toMatchObject({
      code: "version_mismatch"
    });
    expect(await call("speechAcceptTerms", { version: SPEECH_TERMS_VERSION })).toEqual({
      success: true,
      version: SPEECH_TERMS_VERSION
    });
    expect(settings().speechTermsAcceptedVersion).toBe(SPEECH_TERMS_VERSION);
    expect(await call("speechSynthesize", { text: "Hello there.", lang: "en" })).toMatchObject({
      success: true,
      streamId: expect.any(String)
    });
    expect((await call("speechStatus")).terms).toMatchObject({ accepted: true });
  });

  it("stores voice and pace on their own route and leaves every other setting as it was", async () => {
    const enabledModels = [{ provider: "openai", model: "sample-model" }];
    const { call, settings } = rig({
      enabledModels,
      speechVoiceId: "supertonic:M2"
    } as Partial<AppSettings>);
    expect(await call("speechSetPreferences", { speed: 1.5 })).toEqual({ success: true });
    expect(settings()).toMatchObject({
      provider: "openai",
      enabledModels,
      speechVoiceId: "supertonic:M2",
      speechSpeed: 1.5
    });
    await call("speechSetPreferences", { voiceId: "supertonic:F1", speed: 9 });
    expect(settings()).toMatchObject({
      enabledModels,
      speechVoiceId: "supertonic:F1",
      speechSpeed: 2
    });
    expect(await call("speechSetPreferences", { speed: Number.NaN })).toMatchObject({
      code: "invalid"
    });
    expect(() => assertIpcMethodParams("speechSetPreferences", { voiceId: "x" })).toThrow();
    expect(() =>
      assertIpcMethodAuthorized("speechSetPreferences", "companion", { speed: 1.5 })
    ).not.toThrow();
  });

  it("resets the voice to automatic with a null voiceId and keeps it when none is sent", async () => {
    const { call, settings } = rig({ speechVoiceId: "supertonic:M2" });
    expect(() =>
      assertIpcMethodParams("speechSetPreferences", { voiceId: null, speed: 1 })
    ).not.toThrow();
    await call("speechSetPreferences", { speed: 1.1 });
    expect(settings().speechVoiceId).toBe("supertonic:M2");
    await call("speechSetPreferences", { voiceId: null, speed: 1.1 });
    expect(settings().speechVoiceId).toBe("");
    expect((await call("speechStatus")).settings).toEqual({ voiceId: null, speed: 1.1 });
  });

  it("opens a read-aloud stream under the chat the envelope names", async () => {
    const { call, deps } = rig({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION });
    const started = (await call("speechSynthesize", { text: "Hello there." })) as {
      streamId: string;
    };
    expect(deps.speech?.streams.get(started.streamId)?.sessionId).toBe("chat-1");
  });

  it("streams chunk frames without synthesis for output text", async () => {
    const { call, deps } = rig({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION });
    const started = (await call("speechSynthesize", {
      text: "Hello there. How are you?",
      lang: "en",
      output: "text"
    })) as { streamId: string };
    expect(started.streamId).toEqual(expect.any(String));
    const stream = deps.speech?.streams.get(started.streamId);
    const written: Buffer[] = [];
    stream?.attach({
      write: (bytes) => (written.push(bytes), true),
      end: () => {},
      onDrain: () => {}
    });
    await vi.waitFor(() => {
      const kinds = createSpeechFrameDecoder()
        .push(Buffer.concat(written))
        .map((frame) => frame.header.kind);
      expect(kinds).toContain("end");
      expect(kinds).toContain("chunk");
      expect(kinds).not.toContain("audio");
    });
  });

  it("refuses an empty text and cancels a stream by id", async () => {
    const { call } = rig({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION });
    expect(await call("speechSynthesize", { text: "  " })).toMatchObject({ code: "invalid" });
    const started = (await call("speechSynthesize", { text: "Hello there." })) as {
      streamId: string;
    };
    expect(await call("speechCancel", { streamId: started.streamId })).toEqual({ success: true });
    expect(await call("speechCancel", { streamId: "unknown" })).toEqual({ success: false });
  });

  it("runs a talk session: start, submit through the composer path, interrupt, stop", async () => {
    const { call, cancel, sendComposer, deps } = rig({
      speechTermsAcceptedVersion: SPEECH_TERMS_VERSION
    });
    const started = await call("talkStart", { locale: "en", output: "text" });
    expect(started).toMatchObject({ success: true });
    expect(deps.store.getState().talk).toMatchObject({ active: true, phase: "listening" });
    expect(await call("talkSubmit", { text: "What is on today?", locale: "en" })).toMatchObject({
      success: true
    });
    expect(sendComposer).toHaveBeenCalledWith("What is on today?", expect.any(Object));
    expect(deps.store.getState().talk).toMatchObject({
      phase: "thinking",
      lastUserText: "What is on today?"
    });
    expect(await call("talkPlayback", { chunkId: "0.0.0" })).toEqual({ success: false });
    expect(await call("talkInterrupt")).toEqual({ success: true });
    expect(cancel).toHaveBeenCalled();
    expect(await call("talkStop")).toEqual({ success: true });
    expect(deps.store.getState().talk).toBeNull();
    expect(await call("talkSubmit", { text: "Hello", locale: "en" })).toMatchObject({
      code: "no_talk_session"
    });
  });
});

describe("talkSubmit", () => {
  const started = async () => {
    const context = rig({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION });
    await context.call("talkStart", { locale: "en", output: "text" });
    return context;
  };

  it("refuses a turn longer than a talk turn may be", async () => {
    const { call, sendComposer } = await started();
    expect(await call("talkSubmit", { text: "a ".repeat(20_001), locale: "en" })).toMatchObject({
      success: false,
      code: "invalid"
    });
    expect(sendComposer).not.toHaveBeenCalled();
  });

  it("admits a retried client message once and says when the turn waits behind a run", async () => {
    const { call, admitted, deps, enqueueComposerFollowUp } = await started();
    await call("talkSubmit", { text: "What is on today?", locale: "en", clientMessageId: "m-1" });
    expect(admitted).toEqual(["m-1"]);
    deps.store.setState((prev) => ({ ...prev, generating: true }));
    expect(await call("talkSubmit", { text: "And tomorrow?", locale: "en" })).toEqual({
      success: true,
      queued: true
    });
    expect(enqueueComposerFollowUp).toHaveBeenCalledTimes(1);
    expect(deps.store.getState().talk?.lastUserText).toBe("What is on today?");
  });

  it("takes an optional client message id", () => {
    expect(() =>
      assertIpcMethodParams("talkSubmit", { text: "hi", locale: "en", clientMessageId: "m-1" })
    ).not.toThrow();
  });
});

describe("speech method contracts", () => {
  it("validates params before any processor runs", () => {
    expect(() =>
      assertIpcMethodParams("talkStart", { locale: "en", output: "audio" })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("talkStart", { locale: "en", output: "video" })).toThrow();
    expect(() => assertIpcMethodParams("talkSubmit", { text: "hi" })).toThrow();
    expect(() => assertIpcMethodParams("speechAcceptTerms", { version: "1" })).toThrow();
    expect(() => assertIpcMethodParams("talkStop", undefined)).not.toThrow();
  });

  it("gives the phone the talk calls with on-device speech only", () => {
    for (const method of ["speechStatus", "speechAcceptTerms", "talkSubmit", "talkInterrupt"]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {})).not.toThrow();
    }
    expect(() =>
      assertIpcMethodAuthorized("talkStart", "companion", { locale: "en", output: "text" })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodAuthorized("talkStart", "companion", { locale: "en", output: "audio" })
    ).toThrow(/output "text"/);
    expect(() =>
      assertIpcMethodAuthorized("speechSynthesize", "companion", { text: "x", output: "text" })
    ).not.toThrow();
    expect(() => assertIpcMethodAuthorized("speechSynthesize", "companion", { text: "x" })).toThrow(
      /output "text"/
    );
    expect(() =>
      assertIpcMethodAuthorized("speechSynthesize", "companion", { text: "x", output: "audio" })
    ).toThrow(/output "text"/);
  });
});
