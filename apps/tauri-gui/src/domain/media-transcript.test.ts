import { describe, expect, it } from "vitest";
import {
  missingTranscriptText,
  readMediaTranscriptResult,
  transcriptTimestamp
} from "./media-transcript.js";

describe("media transcript", () => {
  it("reads a cached transcript, or says none is cached", () => {
    expect(
      readMediaTranscriptResult({
        success: true,
        available: true,
        locale: "de-DE",
        lines: [{ seconds: 7, text: "Umsatz plus zwölf Prozent." }, { text: "no time" }]
      })
    ).toEqual({
      kind: "transcript",
      locale: "de-DE",
      lines: [{ seconds: 7, text: "Umsatz plus zwölf Prozent." }]
    });
    expect(
      readMediaTranscriptResult({ success: true, available: false, folderTranscriptionOn: true })
    ).toEqual({
      kind: "missing",
      folderTranscriptionOn: true
    });
    expect(
      readMediaTranscriptResult({ success: false, error: "This file is not a recording." })
    ).toEqual({
      kind: "error",
      message: "This file is not a recording."
    });
  });

  it("formats timestamps like a player and explains a missing transcript", () => {
    expect(transcriptTimestamp(0)).toBe("00:00");
    expect(transcriptTimestamp(83.7)).toBe("01:23");
    expect(transcriptTimestamp(3725)).toBe("1:02:05");
    expect(missingTranscriptText(false)).toMatch(/^Ask the agent/);
    expect(missingTranscriptText(true)).toMatch(/background/);
  });
});
