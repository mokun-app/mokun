import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callHelper: vi.fn(),
  detect: vi.fn(),
  transcribe: vi.fn(),
  whisperAvailable: vi.fn(() => true)
}));

vi.mock("./platform-capabilities.js", () => ({
  getPlatformCapabilities: async () => ({
    transcribe: { available: true, engine: "speech-analyzer" }
  })
}));
vi.mock("./platform-helper.js", () => ({
  callHelper: mocks.callHelper,
  helperPath: () => "/fake/helper",
  withSlot: <T>(run: () => Promise<T>) => run()
}));
vi.mock("../../speech/transcribe-whisper.js", () => ({
  whisperAvailable: mocks.whisperAvailable,
  whisperDetectLanguage: mocks.detect,
  whisperTranscribe: mocks.transcribe
}));

import {
  chooseTranscriptionLanguage,
  transcriptLanguageNote,
  transcribeMedia
} from "./platform-transcribe.js";

const transcript = {
  locale: "fr-FR",
  duration: 4,
  segments: [{ start: 0, end: 4, text: "Bonjour." }]
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.whisperAvailable.mockReturnValue(true);
  mocks.callHelper.mockResolvedValue(transcript);
});

describe("chooseTranscriptionLanguage", () => {
  it("prefers a declared language over a detected one", () => {
    expect(chooseTranscriptionLanguage(["ja"], { language: "fr", probability: 0.99 })).toEqual({
      language: "ja",
      source: "declared"
    });
  });

  it("uses the detected language, with its probability, when none is declared", () => {
    expect(chooseTranscriptionLanguage([], { language: "fr", probability: 0.97 })).toEqual({
      language: "fr",
      source: "detected",
      confidence: 0.97
    });
  });

  it("falls back to the engine default and says so", () => {
    expect(chooseTranscriptionLanguage(undefined, null)).toEqual({ source: "system" });
    expect(chooseTranscriptionLanguage(["  "], null)).toEqual({ source: "system" });
  });
});

describe("transcriptLanguageNote", () => {
  it("names the source and the probability of a detected language", () => {
    expect(transcriptLanguageNote({ languageSource: "detected", languageConfidence: 0.9784 })).toBe(
      "[language · detected · p=0.98]"
    );
    expect(transcriptLanguageNote({ languageSource: "system" })).toBe("[language · system]");
    expect(transcriptLanguageNote({})).toBeNull();
  });
});

describe("transcribeMedia language choice", () => {
  it("transcribes in the detected language, not the system locale", async () => {
    mocks.detect.mockResolvedValue({ language: "fr", probability: 0.99 });
    const result = await transcribeMedia("/tmp/appel.m4a");
    expect(mocks.callHelper).toHaveBeenCalledWith(
      "transcribe",
      expect.objectContaining({ locale: "fr" }),
      expect.any(Number)
    );
    expect(result).toMatchObject({
      locale: "fr-FR",
      languageSource: "detected",
      languageConfidence: 0.99
    });
  });

  it("skips the detection pass when a language is declared", async () => {
    await transcribeMedia("/tmp/appel.m4a", { languages: ["de"] });
    expect(mocks.detect).not.toHaveBeenCalled();
    expect(mocks.callHelper).toHaveBeenCalledWith(
      "transcribe",
      expect.objectContaining({ locale: "de" }),
      expect.any(Number)
    );
  });

  it("keeps the engine default, flagged, when detection fails", async () => {
    mocks.detect.mockRejectedValue(new Error("unreadable"));
    const result = await transcribeMedia("/tmp/appel.m4a");
    const sent = mocks.callHelper.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty("locale");
    expect(result.languageSource).toBe("system");
  });

  it("hands the detected language to whisper when the helper has no model for it", async () => {
    mocks.detect.mockResolvedValue({ language: "ja", probability: 0.8 });
    mocks.callHelper.mockRejectedValue(new Error("no speech model for ja"));
    mocks.transcribe.mockResolvedValue({ ...transcript, locale: "ja" });
    const result = await transcribeMedia("/tmp/appel.m4a");
    expect(mocks.transcribe).toHaveBeenCalledWith("/tmp/appel.m4a", ["ja"]);
    expect(result).toMatchObject({ locale: "ja", languageSource: "detected" });
  });
});
