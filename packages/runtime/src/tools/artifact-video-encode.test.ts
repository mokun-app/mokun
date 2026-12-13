import path from "node:path";
import { describe, expect, it } from "vitest";

import { ffmpegMp4Args, pickH264Encoder, resolveFfmpeg } from "./artifact-video-encode.js";
import type { VideoCapture } from "./artifact-video-capture.js";

const RES = path.join(path.sep, "app", "resources");
const BUNDLED = path.join(RES, "ffmpeg", "ffmpeg");
const NESTED = path.join(RES, "Resources", "ffmpeg", "ffmpeg");
const ON_PATH = path.join(path.sep, "usr", "bin", "ffmpeg");
const OVERRIDE = path.join(path.sep, "opt", "ff", "ffmpeg");
const TOOL_PATH = [path.join(path.sep, "usr", "bin")].join(path.delimiter);

function lookup(files: string[], env: NodeJS.ProcessEnv, platform: NodeJS.Platform = "linux") {
  const present = new Set(files);
  return { env, platform, toolPath: TOOL_PATH, exists: (file: string) => present.has(file) };
}

describe("resolveFfmpeg", () => {
  it("prefers MOKUN_FFMPEG, then the bundled copy, then PATH", () => {
    const all = [OVERRIDE, BUNDLED, ON_PATH];
    expect(resolveFfmpeg(lookup(all, { MOKUN_FFMPEG: OVERRIDE, MOKUN_RESOURCES: RES }))).toBe(
      OVERRIDE
    );
    expect(resolveFfmpeg(lookup(all, { MOKUN_RESOURCES: RES }))).toBe(BUNDLED);
    expect(resolveFfmpeg(lookup([ON_PATH], { MOKUN_RESOURCES: RES }))).toBe(ON_PATH);
    expect(resolveFfmpeg(lookup([ON_PATH], {}))).toBe(ON_PATH);
    expect(resolveFfmpeg(lookup([], {}))).toBeNull();
  });

  it("treats a set MOKUN_FFMPEG as authoritative", () => {
    expect(
      resolveFfmpeg(lookup([BUNDLED, ON_PATH], { MOKUN_FFMPEG: OVERRIDE, MOKUN_RESOURCES: RES }))
    ).toBeNull();
  });

  it("finds the nested Resources layout and the Windows executable name", () => {
    expect(resolveFfmpeg(lookup([NESTED], { MOKUN_RESOURCES: RES }))).toBe(NESTED);
    const exe = path.join(RES, "ffmpeg", "ffmpeg.exe");
    expect(resolveFfmpeg(lookup([exe, BUNDLED], { MOKUN_RESOURCES: RES }, "win32"))).toBe(exe);
  });
});

describe("H.264 encoder choice", () => {
  const listing = (...names: string[]) =>
    [
      "Encoders:",
      " V..... = Video",
      " ------",
      ...names.map((name) => ` V....D ${name}              ${name} H.264 (codec h264)`)
    ].join("\n");

  it("prefers x264, falls back to OpenH264 (LGPL builds), else none", () => {
    expect(pickH264Encoder(listing("libopenh264", "libx264"))).toBe("libx264");
    expect(pickH264Encoder(listing("libopenh264", "h264_vaapi"))).toBe("libopenh264");
    expect(pickH264Encoder(listing("h264_nvenc"))).toBeNull();
  });

  it("gives OpenH264 an explicit bitrate and keeps x264 on its CRF default", () => {
    const capture: VideoCapture = {
      frames: [path.join("work", "frame-00000.png")],
      width: 320,
      height: 200,
      fps: 30,
      seconds: 1,
      source: "declared"
    };
    const out = path.join("work", "clip.mp4");
    const openh264 = ffmpegMp4Args(capture, "libopenh264", out);
    expect(openh264.slice(openh264.indexOf("-c:v"), openh264.indexOf("-c:v") + 4)).toEqual([
      "-c:v",
      "libopenh264",
      "-b:v",
      "1000000"
    ]);
    const x264 = ffmpegMp4Args(capture, "libx264", out);
    expect(x264).not.toContain("-b:v");
    expect(x264.at(-1)).toBe(out);
    expect(x264).toContain(path.join("work", "frame-%05d.png"));
  });
});
