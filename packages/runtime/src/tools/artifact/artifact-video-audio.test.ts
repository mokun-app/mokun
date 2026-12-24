import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { renderMotionSoundtrack } from "../../design/motion-sound/index.js";
import { audioFramesWithin, parseWavPcm } from "./artifact-video-audio.js";
import type { VideoCapture } from "./artifact-video-capture.js";
import { encodeMp4, ffmpegMp4Args, findFfmpeg, pickH264Encoder } from "./artifact-video-encode.js";
import { muxWebm } from "./artifact-video-webm.js";

const RATE = 48000;

function soundtrack(seconds: number): Buffer {
  return renderMotionSoundtrack({
    duration: seconds,
    scenes: [{ id: "intro", at: 0 }],
    sounds: [
      { name: "pop", at: 0.1 },
      { name: "whoosh", at: seconds / 2 }
    ],
    score: null
  }).wav;
}

describe("soundtrack WAV as PCM", () => {
  it("reads the rate, channels and samples of the synthesized file", () => {
    const wav = soundtrack(1.5);
    const audio = parseWavPcm(wav);
    expect(audio).toMatchObject({ sampleRate: RATE, channels: 2 });
    expect(audio.pcm.length).toBe(1.5 * RATE * 4);
    expect(audioFramesWithin(audio, 1)).toBe(RATE);
    expect(audioFramesWithin(audio, 9)).toBe(1.5 * RATE);
    expect(audioFramesWithin(audio, 0)).toBe(0);
  });

  it("refuses what is not a 16-bit WAV", () => {
    expect(() => parseWavPcm(Buffer.from("not a wav file at all"))).toThrow(/not a WAV/);
    const float = Buffer.from(soundtrack(0.2));
    float.writeUInt16LE(32, 34);
    expect(() => parseWavPcm(float)).toThrow(/16-bit/);
  });
});

// ── A reader for the parts of a WebM the mux writes ─────────────────────────

function vint(
  bytes: Uint8Array,
  at: number,
  keepMarker: boolean
): { value: number; length: number } {
  const first = bytes[at]!;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i += 1) value = value * 256 + bytes[at + i]!;
  return { value, length };
}

interface WebmRead {
  tracks: Array<{ number: number; codec: string; head: string; channels: number }>;
  blocks: Array<{ track: number; ms: number; cluster: number }>;
}

function readWebm(bytes: Uint8Array): WebmRead {
  const out: WebmRead = { tracks: [], blocks: [] };
  const masters = new Set([0x18538067, 0x1654ae6b, 0xae, 0xe1, 0xe0, 0x1f43b675]);
  let cluster = -1;
  let clusterStart = 0;
  const walk = (start: number, end: number): void => {
    for (let at = start; at < end;) {
      const id = vint(bytes, at, true);
      const size = vint(bytes, at + id.length, false);
      const body = at + id.length + size.length;
      const uint = (): number =>
        bytes.subarray(body, body + size.value).reduce((sum, byte) => sum * 256 + byte, 0);
      if (id.value === 0xae) out.tracks.push({ number: 0, codec: "", head: "", channels: 0 });
      if (id.value === 0x1f43b675) cluster += 1;
      if (masters.has(id.value)) walk(body, body + size.value);
      else if (id.value === 0xd7) out.tracks.at(-1)!.number = uint();
      else if (id.value === 0x86)
        out.tracks.at(-1)!.codec = new TextDecoder().decode(
          bytes.subarray(body, body + size.value)
        );
      else if (id.value === 0x63a2)
        out.tracks.at(-1)!.head = new TextDecoder().decode(bytes.subarray(body, body + 8));
      else if (id.value === 0x9f) out.tracks.at(-1)!.channels = uint();
      else if (id.value === 0xe7) clusterStart = uint();
      else if (id.value === 0xa3) {
        const track = vint(bytes, body, false);
        const relative = new DataView(bytes.buffer, bytes.byteOffset + body + track.length, 2);
        out.blocks.push({ track: track.value, ms: clusterStart + relative.getInt16(0), cluster });
      }
      at = body + size.value;
    }
  };
  walk(0, bytes.length);
  return out;
}

describe("muxWebm with an Opus track", () => {
  const video = { codec: "vp9", width: 320, height: 200, fps: 10, durationMs: 4000 } as const;
  const frames = Array.from({ length: 40 }, (_, i) => ({
    timestampUs: i * 100_000,
    key: i % 20 === 0,
    data: new Uint8Array([i])
  }));
  const packets = Array.from({ length: 200 }, (_, i) => ({
    timestampUs: i * 20_000,
    key: true,
    data: new Uint8Array([200, i])
  }));
  const opus = { codec: "opus", sampleRate: RATE, channels: 2, preSkip: 312 } as const;

  it("declares a second track and puts every packet in the cluster that covers it", () => {
    const read = readWebm(muxWebm(video, frames, { track: opus, chunks: packets }));
    expect(read.tracks.map(({ number, codec }) => [number, codec])).toEqual([
      [1, "V_VP9"],
      [2, "A_OPUS"]
    ]);
    expect(read.tracks[1]).toMatchObject({ head: "OpusHead", channels: 2 });
    const audio = read.blocks.filter((block) => block.track === 2);
    expect(audio.map((block) => block.ms)).toEqual(packets.map((p) => p.timestampUs / 1000));
    // Two key frames, so two clusters; the second starts at 2000 ms and holds the later packets.
    expect(new Set(read.blocks.map((block) => block.cluster)).size).toBe(2);
    expect(audio.find((block) => block.ms === 1980)?.cluster).toBe(0);
    expect(audio.find((block) => block.ms === 2000)?.cluster).toBe(1);
    const second = read.blocks.filter((block) => block.cluster === 1).map((block) => block.ms);
    expect(second).toEqual([...second].sort((a, b) => a - b));
  });

  it("writes the encoder's own identification header when it reports one", () => {
    const head = new Uint8Array(19);
    head.set(new TextEncoder().encode("OpusHead"));
    const read = readWebm(
      muxWebm(video, frames, { track: { ...opus, head }, chunks: packets.slice(0, 3) })
    );
    expect(read.tracks[1]?.head).toBe("OpusHead");
  });

  it("is the one-track file it always was without audio", () => {
    const silent = muxWebm(video, frames);
    expect(readWebm(silent).tracks).toHaveLength(1);
    expect(Buffer.from(muxWebm(video, frames, undefined)).equals(Buffer.from(silent))).toBe(true);
  });
});

// ── MP4 ─────────────────────────────────────────────────────────────────────

describe("ffmpeg arguments with a soundtrack", () => {
  const capture: VideoCapture = {
    frames: Array.from({ length: 15 }, (_, i) => path.join("work", `frame-${i}.png`)),
    width: 320,
    height: 200,
    fps: 10,
    seconds: 1.5,
    source: "declared"
  };

  it("adds the WAV as a second input, AAC, padded and cut at the film's length", () => {
    const args = ffmpegMp4Args(capture, "libx264", "clip.mp4", "sound.wav");
    const inputs = args.flatMap((arg, i) => (arg === "-i" ? [args[i + 1]] : []));
    expect(inputs).toEqual([path.join("work", "frame-%05d.png"), "sound.wav"]);
    expect(args.slice(args.indexOf("-c:a"), args.indexOf("-c:a") + 2)).toEqual(["-c:a", "aac"]);
    expect(args).toContain("apad");
    expect(args[args.indexOf("-t") + 1]).toBe("1.5");
    expect(args.at(-1)).toBe("clip.mp4");
  });

  it("is the argument list it always was without one", () => {
    const args = ffmpegMp4Args(capture, "libx264", "clip.mp4");
    for (const flag of ["-c:a", "-map", "-af", "-t"]) expect(args).not.toContain(flag);
    expect(args.filter((arg) => arg === "-i")).toHaveLength(1);
  });
});

function ffprobeAvailable(): boolean {
  try {
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function h264Available(): boolean {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return false;
  try {
    return (
      pickH264Encoder(execFileSync(ffmpeg, ["-hide_banner", "-encoders"], { encoding: "utf8" })) !==
      null
    );
  } catch {
    return false;
  }
}

interface Probe {
  streams: Array<{ codec_type: string; codec_name: string; duration?: string }>;
}

function probe(file: string): Probe {
  return JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file], {
      encoding: "utf8"
    })
  ) as Probe;
}

describe.skipIf(!ffprobeAvailable() || !h264Available())("MP4 with a soundtrack (ffmpeg)", () => {
  async function mp4(filmSeconds: number, soundSeconds: number): Promise<Probe> {
    const { default: sharp } = await import("sharp");
    const dir = makeTempDirSync("mokun-mp4-sound-");
    const fps = 10;
    const frames: string[] = [];
    for (let i = 0; i < filmSeconds * fps; i += 1) {
      const file = path.join(dir, `frame-${String(i).padStart(5, "0")}.png`);
      await sharp({
        create: { width: 64, height: 48, channels: 3, background: { r: i * 8, g: 40, b: 90 } }
      })
        .png()
        .toFile(file);
      frames.push(file);
    }
    const wav = path.join(dir, "sound.wav");
    writeFileSync(wav, soundtrack(soundSeconds));
    const capture: VideoCapture = {
      frames,
      width: 64,
      height: 48,
      fps,
      seconds: filmSeconds,
      source: "declared"
    };
    const out = path.join(dir, "clip.mp4");
    const result = await encodeMp4(capture, out, { engines: ["ffmpeg"], audio: wav });
    expect(result.audio).toBe(true);
    return probe(out);
  }

  const seconds = (probed: Probe, type: string): number =>
    Number(probed.streams.find((stream) => stream.codec_type === type)?.duration);

  it("cuts a longer soundtrack at the film's length", async () => {
    const probed = await mp4(1.5, 4);
    expect(probed.streams.find((s) => s.codec_type === "audio")?.codec_name).toBe("aac");
    expect(seconds(probed, "video")).toBeCloseTo(1.5, 1);
    expect(seconds(probed, "audio")).toBeCloseTo(1.5, 1);
  }, 60_000);

  it("pads a shorter soundtrack with silence to the film's length", async () => {
    const probed = await mp4(2, 0.5);
    expect(seconds(probed, "audio")).toBeCloseTo(2, 1);
    expect(seconds(probed, "video")).toBeCloseTo(2, 1);
  }, 60_000);
});
