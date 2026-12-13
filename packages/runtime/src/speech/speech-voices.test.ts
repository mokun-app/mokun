import { describe, expect, it } from "vitest";
import {
  defaultSpeechVoice,
  findSpeechVoice,
  listSpeechVoices,
  resolveSpeechVoice
} from "./speech-voices.js";

describe("speech voice catalog", () => {
  it("lists ten Supertonic presets and 103 Kokoro speakers with unique ids", () => {
    expect(listSpeechVoices("supertonic")).toHaveLength(10);
    expect(listSpeechVoices("kokoro-zh")).toHaveLength(103);
    const ids = listSpeechVoices().map((voice) => voice.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("numbers speaker ids from zero without gaps per engine", () => {
    for (const engine of ["supertonic", "kokoro-zh"] as const) {
      const sids = listSpeechVoices(engine).map((voice) => voice.sid);
      expect(sids).toEqual(sids.map((_, index) => index));
    }
  });

  it("places Kokoro's English, female and male ranges at 0-2, 3-57, 58-102", () => {
    expect(findSpeechVoice("kokoro-zh:0")).toMatchObject({ name: "af_maple", languages: ["en"] });
    expect(findSpeechVoice("kokoro-zh:3")).toMatchObject({
      gender: "female",
      languages: ["zh", "en"]
    });
    expect(findSpeechVoice("kokoro-zh:57")?.gender).toBe("female");
    expect(findSpeechVoice("kokoro-zh:58")?.gender).toBe("male");
    expect(findSpeechVoice("kokoro-zh:102")?.gender).toBe("male");
  });

  it("orders Supertonic presets F1-F5 then M1-M5", () => {
    expect(listSpeechVoices("supertonic").map((voice) => voice.name)).toEqual([
      "F1",
      "F2",
      "F3",
      "F4",
      "F5",
      "M1",
      "M2",
      "M3",
      "M4",
      "M5"
    ]);
  });

  it("resolves a voice of another engine to the routed engine's default", () => {
    expect(resolveSpeechVoice("supertonic", "supertonic:M2").sid).toBe(6);
    expect(resolveSpeechVoice("supertonic", "kokoro-zh:70")).toBe(defaultSpeechVoice("supertonic"));
    expect(resolveSpeechVoice("kokoro-zh", "nonsense")).toBe(defaultSpeechVoice("kokoro-zh"));
  });
});
