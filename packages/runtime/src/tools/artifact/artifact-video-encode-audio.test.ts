import { writeFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { VideoCapture } from "./artifact-video-capture.js";

const helper = vi.hoisted(() => ({
  capability: { available: true } as { available: boolean; audio?: boolean },
  requests: [] as Array<Record<string, unknown>>
}));

vi.mock("../document/platform-services.js", () => ({
  getPlatformCapabilities: async () => ({ "encode-video": helper.capability }),
  encodeVideoFrames: async (request: { out: string } & Record<string, unknown>) => {
    helper.requests.push(request);
    writeFileSync(request.out, "mp4 bytes");
    return { path: request.out, frames: 1, width: 2, height: 2, duration: 0.1 };
  }
}));

const { encodeMp4 } = await import("./artifact-video-encode.js");

const capture: VideoCapture = {
  frames: ["frame-00000.png"],
  width: 2,
  height: 2,
  fps: 10,
  seconds: 0.1,
  source: "declared"
};

describe("encodeMp4 through the platform helper", () => {
  const out = path.join(makeTempDirSync("mokun-mp4-helper-"), "clip.mp4");
  beforeEach(() => {
    helper.requests = [];
  });

  it("hands the soundtrack to a helper that reports it can mux audio", async () => {
    helper.capability = { available: true, audio: true };
    const result = await encodeMp4(capture, out, { engines: ["helper"], audio: "/work/sound.wav" });
    expect(result).toMatchObject({ engine: "helper", audio: true });
    expect(helper.requests).toHaveLength(1);
    expect(helper.requests[0]).toMatchObject({ audio: "/work/sound.wav" });
  });

  it("never sends one to an older helper, which would drop it: the clip is silent and says so", async () => {
    helper.capability = { available: true };
    const result = await encodeMp4(capture, out, { engines: ["helper"], audio: "/work/sound.wav" });
    expect(result).toMatchObject({ engine: "helper", audio: false });
    expect(helper.requests).toHaveLength(1);
    expect(helper.requests[0]).not.toHaveProperty("audio");
  });

  it("asks for no audio when there is no soundtrack", async () => {
    helper.capability = { available: true, audio: true };
    const result = await encodeMp4(capture, out, { engines: ["helper"] });
    expect(result.audio).toBe(false);
    expect(helper.requests[0]).not.toHaveProperty("audio");
  });
});
