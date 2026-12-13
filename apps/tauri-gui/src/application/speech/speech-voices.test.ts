import { describe, expect, it } from "vitest";
import type { SpeechVoice } from "../../domain/speech.js";
import {
  orderedVoices,
  speedOptions,
  speedSelection,
  voiceLabel,
  voicesSpeaking
} from "./speech-voices.js";

function voice(id: string, languages: string[], name = id): SpeechVoice {
  return { id, engine: "supertonic", name, gender: "f", languages };
}

describe("voice labels", () => {
  it("names the languages of a voice, or calls it multilingual", () => {
    expect(voiceLabel(voice("a", ["de"], "Anna"))).toBe("Anna · German");
    expect(voiceLabel(voice("b", ["en", "de"], "Ben"))).toBe("Ben · English, German");
    expect(voiceLabel(voice("c", ["en", "de", "fr", "es"], "Cleo"))).toBe("Cleo · Multilingual");
    expect(voiceLabel(voice("d", [], "Dan"))).toBe("Dan");
  });

  it("puts the multilingual voices first", () => {
    const voices = [voice("z", ["de"]), voice("m", ["en", "de", "fr", "es"]), voice("a", ["de"])];
    expect(orderedVoices(voices).map((v) => v.id)).toEqual(["m", "a", "z"]);
  });

  it("offers the voices that speak the locale, else all", () => {
    const voices = [voice("a", ["de"]), voice("b", ["en"])];
    expect(voicesSpeaking(voices, "de-DE").map((v) => v.id)).toEqual(["a"]);
    expect(voicesSpeaking(voices, "ja-JP")).toHaveLength(2);
  });
});

describe("speed options", () => {
  it("keeps a stored speed between the steps as its own option", () => {
    expect(speedOptions(1).map((o) => o.label)).toEqual(["0.8×", "1×", "1.2×", "1.5×"]);
    expect(speedOptions(1.1).map((o) => o.value)).toEqual([0.8, 1, 1.1, 1.2, 1.5]);
    expect(speedSelection(1.2000001)).toBe(1.2);
    expect(speedSelection(1.1)).toBe(1.1);
  });
});
