import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { SPEECH_PIN, selectSpeechFiles, speechPinProblems } from "./stage-speech-models.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const pin = JSON.parse(readFileSync(path.join(ROOT, SPEECH_PIN), "utf8"));

describe("speech model pin", () => {
  it("pins every download by https url, size and sha256", () => {
    expect(speechPinProblems(pin)).toEqual([]);
    expect(Object.keys(pin.engines)).toEqual(["supertonic", "kokoro-zh", "vad"]);
  });

  it("flags an unpinned digest and an empty selection", () => {
    const broken = structuredClone(pin);
    broken.engines.supertonic.archive.sha256 = "TODO";
    broken.engines.vad.files = [];
    expect(speechPinProblems(broken)).toEqual([
      "supertonic archive: sha256 is not pinned",
      "vad: nothing to stage"
    ]);
  });

  it("ships the OpenRAIL-M text and a modification notice for Supertonic", () => {
    const { files, notice, license } = pin.engines.supertonic;
    expect(license).toBe("OpenRAIL-M");
    expect(files.map((file) => file.name)).toContain("LICENSE");
    expect(notice.join(" ")).toMatch(/Attachment A/);
  });
});

describe("selectSpeechFiles", () => {
  const kokoro = [
    "LICENSE",
    "README.md",
    "model.int8.onnx",
    "voices.bin",
    "tokens.txt",
    "lexicon-us-en.txt",
    "lexicon-gb-en.txt",
    "lexicon-zh.txt",
    "date-zh.fst",
    "number-zh.fst",
    "dict/jieba.dict.utf8",
    "dict/hmm_model.utf8",
    "espeak-ng-data/en_dict",
    "espeak-ng-data/voices/a"
  ];

  it("keeps the model, lexicons, rule FSTs and dict/ and drops espeak data and foreign lexicons", () => {
    const kept = selectSpeechFiles(kokoro, pin.engines["kokoro-zh"].keep);
    expect(kept).toContain("date-zh.fst");
    expect(kept).toContain("dict/hmm_model.utf8");
    expect(kept).toContain("LICENSE");
    expect(kept.some((file) => file.startsWith("espeak-ng-data/"))).toBe(false);
    expect(kept).not.toContain("lexicon-gb-en.txt");
  });

  it("fails when a required file or glob matches nothing", () => {
    const withoutVoices = kokoro.filter((file) => file !== "voices.bin");
    expect(() => selectSpeechFiles(withoutVoices, pin.engines["kokoro-zh"].keep)).toThrow(
      /no voices\.bin/
    );
    const withoutFsts = kokoro.filter((file) => !file.endsWith(".fst"));
    expect(() => selectSpeechFiles(withoutFsts, pin.engines["kokoro-zh"].keep)).toThrow(
      /no \*\.fst/
    );
  });

  it("matches a glob only at the archive root", () => {
    const keep = { required: ["*.fst"], optional: [] };
    expect(selectSpeechFiles(["a.fst", "sub/b.fst"], keep)).toEqual(["a.fst"]);
  });
});
