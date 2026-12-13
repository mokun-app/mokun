import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { describe, expect, it, vi } from "vitest";
import { createSpeechApi } from "./speech-api.js";

function api(result: unknown, outcome?: Partial<ExecuteOutcome>) {
  const execute = vi.fn(
    async (): Promise<ExecuteOutcome> =>
      ({ kind: "ok", id: "r", result, ...outcome }) as ExecuteOutcome
  );
  return { execute, speech: createSpeechApi(execute) };
}

describe("createSpeechApi", () => {
  it("names the chat on the session-scoped calls and sends the audio output", async () => {
    const { execute, speech } = api({ success: true, streamId: "st-1" });
    const read = await speech.synthesize({
      sessionId: "chat-1",
      text: "Hallo",
      messageId: "m1",
      lang: "de"
    });
    expect(read).toEqual({ ok: true, value: { streamId: "st-1" } });
    expect(execute).toHaveBeenCalledWith(
      "speechSynthesize",
      { text: "Hallo", output: "audio", messageId: "m1", lang: "de" },
      { sessionId: "chat-1" }
    );
    await speech.talkStart({ sessionId: "chat-2", locale: "en-US" });
    expect(execute).toHaveBeenLastCalledWith(
      "talkStart",
      { locale: "en-US", output: "audio" },
      { sessionId: "chat-2" }
    );
  });

  it("sends the talk controls with their params and no params where there are none", async () => {
    const { execute, speech } = api({ success: true });
    await speech.talkStop("c");
    expect(execute).toHaveBeenLastCalledWith("talkStop", undefined, { sessionId: "c" });
    await speech.talkPlayback("c", "1.0.0");
    expect(execute).toHaveBeenLastCalledWith(
      "talkPlayback",
      { chunkId: "1.0.0" },
      { sessionId: "c" }
    );
    await speech.talkInterrupt("c");
    expect(execute).toHaveBeenLastCalledWith("talkInterrupt", undefined, { sessionId: "c" });
    await speech.cancel("st");
    expect(execute).toHaveBeenLastCalledWith("speechCancel", { streamId: "st" }, undefined);
    await speech.setPreferences({ voiceId: null, speed: 1.1 });
    expect(execute).toHaveBeenLastCalledWith(
      "speechSetPreferences",
      { speed: 1.1, voiceId: null },
      undefined
    );
    await speech.setPreferences({ speed: 0.9 });
    expect(execute).toHaveBeenLastCalledWith("speechSetPreferences", { speed: 0.9 }, undefined);
  });

  it("reads a queued submit", async () => {
    const { speech } = api({ success: true, queued: true });
    expect(
      await speech.talkSubmit({
        sessionId: "c",
        text: "Hi",
        locale: "en",
        clientMessageId: "x1"
      })
    ).toEqual({ ok: true, value: { queued: true } });
  });

  it("returns a refusal with its code, and a submit refusal with its reason", async () => {
    const terms = api({ success: false, code: "terms_required", error: "accept first" });
    expect(await terms.speech.talkStart({ sessionId: "c", locale: "de" })).toEqual({
      ok: false,
      message: "accept first",
      refusal: { code: "terms_required", message: "accept first" }
    });
    const submit = api({ success: false, reason: "too long", code: "invalid" });
    const result = await submit.speech.talkSubmit({
      sessionId: "c",
      text: "x",
      locale: "de",
      clientMessageId: "y"
    });
    expect(result).toMatchObject({ ok: false, message: "too long", refusal: { code: "invalid" } });
  });

  it("turns a transport failure into a message and an odd answer into a failure", async () => {
    const lost = api(undefined, { kind: "transportError", message: "connection closed" });
    expect(await lost.speech.status()).toEqual({ ok: false, message: "connection closed" });
    const odd = api({ success: true });
    expect((await odd.speech.talkStart({ sessionId: "c", locale: "de" })).ok).toBe(false);
  });
});
