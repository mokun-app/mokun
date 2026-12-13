import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  cachedDocumentArtifact,
  clearDocumentArtifactCache
} from "../tools/document/artifact-cache.js";
import { MEDIA_EXTENSIONS } from "../tools/document/platform-services.js";
import type { DocumentArtifact } from "../tools/document/types.js";
import { assertIpcMethodParams } from "./parameter-validation.js";
import { readMediaTranscript } from "./media-transcript.js";

afterEach(() => clearDocumentArtifactCache());

function transcriptArtifact(file: string): DocumentArtifact {
  const first =
    "[transcript · de-DE · 140 s]\n[language · detected · p=0.97]\n[00:00:00] Willkommen zum Quartalsbericht.\n[00:00:07] Umsatz plus zwölf Prozent.";
  const second = "[00:02:03] Fragen bitte am Ende.";
  return {
    filename: path.basename(file),
    kind: "media",
    units: [
      { kind: "section", index: 1, title: "00:00:00", ref: "t=00:00:00", text: first },
      { kind: "section", index: 2, title: "00:02:03", ref: "t=00:02:03", text: second }
    ],
    text: `${first}\n${second}`,
    charCount: first.length + second.length,
    truncated: false,
    visionCapable: false,
    extractionOutcome: "complete",
    source: { declaredExtension: "m4a", detectedMediaType: "audio/mp4", sourceBytes: 4 }
  } as DocumentArtifact;
}

describe("readMediaTranscript", () => {
  it("reads a cached transcript as timed lines", async () => {
    const root = await makeTempDir("mokun-media-transcript-");
    const file = path.join(root, "talk.m4a");
    await writeFile(file, "fake");
    await cachedDocumentArtifact(file, async () => transcriptArtifact(file));
    expect(await readMediaTranscript(root, "talk.m4a", [])).toEqual({
      success: true,
      available: true,
      folderTranscriptionOn: false,
      locale: "de-DE",
      lines: [
        { seconds: 0, text: "Willkommen zum Quartalsbericht." },
        { seconds: 7, text: "Umsatz plus zwölf Prozent." },
        { seconds: 123, text: "Fragen bitte am Ende." }
      ]
    });
  });

  it("never transcribes: without a cached transcript it says there is none", async () => {
    const root = await makeTempDir("mokun-media-transcript-none-");
    await writeFile(path.join(root, "clip.mp4"), "fake");
    expect(await readMediaTranscript(root, "clip.mp4", [])).toEqual({
      success: true,
      available: false,
      folderTranscriptionOn: false
    });
  });

  it("covers every Canvas media format with a recording the document plane transcribes", async () => {
    const contract = JSON.parse(
      await readFile(
        new URL("../../../../contracts/canvas-renderers.json", import.meta.url),
        "utf8"
      )
    ) as { extensions: { audio: string[]; video: string[] } };
    for (const ext of [...contract.extensions.audio, ...contract.extensions.video]) {
      expect(MEDIA_EXTENSIONS as readonly string[]).toContain(ext);
    }
  });

  it("answers only for recordings inside the chat's folders", async () => {
    const root = await makeTempDir("mokun-media-transcript-kind-");
    await writeFile(path.join(root, "notes.md"), "# x");
    expect((await readMediaTranscript(root, "notes.md", [])).error).toBe(
      "This file is not a recording."
    );
    const outside = await makeTempDir("mokun-media-transcript-out-");
    await writeFile(path.join(outside, "a.mp3"), "x");
    expect((await readMediaTranscript(root, path.join(outside, "a.mp3"), [])).error).toBe(
      "This file is outside the chat's folders."
    );
    expect(() => assertIpcMethodParams("readMediaTranscript", { path: "a.mp3" })).not.toThrow();
  });
});
