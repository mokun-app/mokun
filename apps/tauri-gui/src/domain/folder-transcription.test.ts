import { describe, expect, it } from "vitest";

import {
  folderTranscriptionConfirmMessage,
  folderTranscriptionStateLine,
  folderTranscriptionSummary,
  readFolderTranscriptionPlan,
  showsFolderTranscription,
  transcriptionDurationText
} from "./folder-transcription.js";

const wire = {
  success: true,
  plan: {
    folder: "/home/x/Interviews",
    enabled: false,
    available: true,
    engine: "whisper",
    files: 3,
    sizeBytes: 1_000_000,
    durationSeconds: 4_320,
    durationExact: true,
    estimatedSeconds: 260,
    examples: ["a.m4a", 7],
    truncated: false
  }
};

describe("folder transcription copy", () => {
  it("reads the runtime plan tolerantly and returns null without a working folder", () => {
    expect(readFolderTranscriptionPlan(wire)).toMatchObject({
      files: 3,
      engine: "whisper",
      reason: null,
      examples: ["a.m4a"]
    });
    expect(readFolderTranscriptionPlan({ success: true, plan: null })).toBeNull();
    expect(readFolderTranscriptionPlan({ plan: { folder: 1 } })).toBeNull();
  });

  it("matches the Mac wording", () => {
    const plan = readFolderTranscriptionPlan(wire)!;
    expect(transcriptionDurationText(30)).toBe("under a minute");
    expect(transcriptionDurationText(7_200)).toBe("2 h");
    expect(folderTranscriptionSummary(plan)).toBe("3 recordings · 1 h 12 min");
    expect(folderTranscriptionSummary({ ...plan, files: 1, durationExact: false })).toBe(
      "1 recording · about 1 h 12 min"
    );
    expect(folderTranscriptionConfirmMessage(plan)).toContain("about 4 min");
    expect(folderTranscriptionConfirmMessage(plan)).toContain("your folder is not changed");
    expect(
      folderTranscriptionStateLine({ ...plan, available: false, reason: "no speech engine" })
    ).toContain("no speech engine");
    expect(showsFolderTranscription({ ...plan, files: 0 })).toBe(false);
    expect(showsFolderTranscription({ ...plan, files: 0, enabled: true })).toBe(true);
  });
});
