import { describe, expect, it } from "vitest";
import { readOpenedStream, readSpeechRefusal, readSpeechStatus } from "./speech.js";

const status = {
  success: true,
  engines: { supertonic: { available: true }, "kokoro-zh": { available: false } },
  recognition: { available: true },
  voices: [
    {
      id: "supertonic:F1",
      engine: "supertonic",
      sid: 0,
      name: "Mia",
      gender: "f",
      languages: ["en"]
    },
    { nonsense: true }
  ],
  terms: { version: 1, accepted: false, locale: "de", title: "Hinweis", text: "Text" },
  settings: { voiceId: null, speed: 1.2 }
};

describe("readSpeechStatus", () => {
  it("reads what the voices can do and the terms", () => {
    const read = readSpeechStatus(status);
    expect(read?.canSpeak).toBe(true);
    expect(read?.recognitionAvailable).toBe(true);
    expect(read?.voices.map((voice) => voice.id)).toEqual(["supertonic:F1"]);
    expect(read?.terms).toEqual({
      version: 1,
      accepted: false,
      locale: "de",
      title: "Hinweis",
      text: "Text"
    });
    expect(read?.settings).toEqual({ voiceId: null, speed: 1.2 });
  });

  it("cannot speak when no engine is installed", () => {
    const none = { ...status, engines: { supertonic: { available: false } } };
    expect(readSpeechStatus(none)?.canSpeak).toBe(false);
  });

  it("is null for a refusal or a status without terms", () => {
    expect(readSpeechStatus({ success: false })).toBeNull();
    expect(readSpeechStatus({ ...status, terms: undefined })).toBeNull();
    expect(readSpeechStatus(null)).toBeNull();
  });
});

describe("refusals and opened streams", () => {
  it("reads the refusal code and falls back to invalid", () => {
    expect(readSpeechRefusal({ success: false, code: "terms_required", error: "x" })).toEqual({
      code: "terms_required",
      message: "x"
    });
    expect(readSpeechRefusal({ success: false, code: "from_the_future" })?.code).toBe("invalid");
    expect(readSpeechRefusal({ success: true })).toBeNull();
  });

  it("reads the stream id of an opened stream", () => {
    expect(readOpenedStream({ success: true, streamId: "s1" })).toBe("s1");
    expect(readOpenedStream({ success: false, code: "invalid" })).toBeNull();
    expect(readOpenedStream({ success: true })).toBeNull();
  });
});
