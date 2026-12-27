import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ARTIFACT_EXPORT_FORMATS, artifactExportFormatsFor } from "./artifact-export.js";
import { MAX_VIDEO_DURATION_S, MIN_VIDEO_DURATION_S } from "./artifact-video-capture.js";
import { MAX_VIDEO_FPS, resolveVideoFps, VIDEO_EXPORT_FORMATS } from "./artifact-video.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/artifact-export-formats.json", import.meta.url),
    "utf8"
  )
) as {
  formats: Array<{ id: string; kind: "still" | "video" | "audio" }>;
  durationSeconds: { min: number; max: number };
  fps: { min: number; max: number };
};

const ofKind = (kind: string): string[] =>
  contract.formats.filter((format) => format.kind === kind).map((format) => format.id);

describe("contracts/artifact-export-formats.json", () => {
  it("lists the formats the route takes, in order", () => {
    expect(contract.formats.map((format) => format.id)).toEqual(ARTIFACT_EXPORT_FORMATS);
  });

  it("names the kind of each format", () => {
    const stills = artifactExportFormatsFor({ deckStage: true, deckProject: false });
    const sound = artifactExportFormatsFor({
      deckStage: true,
      deckProject: false,
      motion: true,
      sound: true,
      videoFormats: []
    });
    expect(ofKind("still")).toEqual(stills);
    expect(ofKind("video")).toEqual(VIDEO_EXPORT_FORMATS);
    expect(ofKind("audio")).toEqual(sound.filter((format) => !stills.includes(format)));
  });

  it("states the recording bounds", () => {
    expect(contract.durationSeconds).toEqual({
      min: MIN_VIDEO_DURATION_S,
      max: MAX_VIDEO_DURATION_S
    });
    expect(contract.fps.max).toBe(MAX_VIDEO_FPS);
    expect(resolveVideoFps("mp4", 0)).toBe(contract.fps.min);
  });
});
