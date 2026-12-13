import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  resolveCandidateForPath,
  shouldIndexFile
} from "../../project-knowledge/project-knowledge-helpers.js";
import { readMediaDuration } from "./media-duration.js";
import {
  mediaTranscriptionEnabledFor,
  planFolderTranscription,
  resetMediaTranscriptionCache,
  setMediaTranscription
} from "./media-transcription.js";
import { getPlatformCapabilities } from "./platform-services.js";

function wav(seconds: number): Buffer {
  const rate = 16_000;
  const data = Buffer.alloc(rate * 2 * seconds);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

function flac(samples: number, rate: number): Buffer {
  const info = Buffer.alloc(34);
  // sample rate (20) | channels-1 (3) | bits-1 (5) | total samples (36)
  const packed = (BigInt(rate) << 44n) | (1n << 41n) | (15n << 36n) | BigInt(samples);
  info.writeBigUInt64BE(packed, 10);
  return Buffer.concat([Buffer.from("fLaC", "latin1"), Buffer.from([0x80, 0, 0, 34]), info]);
}

function ogg(seconds: number): Buffer {
  const first = Buffer.alloc(128);
  first.write("OggS", 0, "latin1");
  first.write("OpusHead", 28, "latin1");
  first.writeUInt16LE(312, 38); // pre-skip
  const last = Buffer.alloc(64);
  last.write("OggS", 0, "latin1");
  last.writeBigUInt64LE(BigInt(48_000 * seconds + 312), 6);
  return Buffer.concat([first, Buffer.alloc(4096), last]);
}

function mp3(frames: number | null, totalBytes: number): Buffer {
  const out = Buffer.alloc(totalBytes);
  out.set([0xff, 0xfb, 0x90, 0x00], 0); // MPEG-1 Layer III, 128 kbit/s, 44.1 kHz, stereo
  if (frames !== null) {
    out.write("Xing", 36, "latin1");
    out.writeUInt32BE(1, 40); // frames field present
    out.writeUInt32BE(frames, 44);
  }
  return out;
}

function box(type: string, payload: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, payload]);
}

function mp4(timescale: number, duration: number): Buffer {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(timescale, 12);
  mvhd.writeUInt32BE(duration, 16);
  // moov after mdat, as many recorders write it.
  return Buffer.concat([
    box("ftyp", Buffer.from("M4A \0\0\0\0", "latin1")),
    box("mdat", Buffer.alloc(2048)),
    box("moov", box("mvhd", mvhd))
  ]);
}

describe("media durations from container headers", () => {
  it("reads WAV, FLAC, Ogg Opus, MP3 (Xing and CBR) and MP4 without decoding", async () => {
    const dir = await makeTempDir("mokun-media-duration-");
    const files: Record<string, Buffer> = {
      "a.wav": wav(3),
      "b.flac": flac(441_000, 44_100),
      "c.ogg": ogg(5),
      "d.mp3": mp3(383, 2048),
      "e.mp3": mp3(null, 160_000),
      "f.m4a": mp4(600, 4200),
      "g.mp3": Buffer.from("not audio at all")
    };
    for (const [name, bytes] of Object.entries(files)) writeFileSync(path.join(dir, name), bytes);
    const read = async (name: string) => readMediaDuration(path.join(dir, name));
    expect(await read("a.wav")).toEqual({ seconds: 3, exact: true });
    expect(await read("b.flac")).toEqual({ seconds: 10, exact: true });
    expect(await read("c.ogg")).toEqual({ seconds: 5, exact: true });
    expect((await read("d.mp3"))!.seconds).toBeCloseTo((383 * 1152) / 44_100, 3);
    expect(await read("e.mp3")).toEqual({ seconds: (160_000 * 8) / 128_000, exact: false });
    expect(await read("f.m4a")).toEqual({ seconds: 7, exact: true });
    expect(await read("g.mp3")).toBeNull();
  });

  it.skipIf(process.platform !== "darwin")(
    "matches afinfo on real recordings (AIFF, WAV, M4A, CAF, FLAC)",
    async () => {
      const dir = await makeTempDir("mokun-media-real-");
      const aiff = path.join(dir, "speech.aiff");
      execFileSync("/usr/bin/say", ["-o", aiff, "Guten Tag, das ist eine Aufnahme für die Dauer."]);
      const expected = Number(
        /estimated duration: ([\d.]+)/.exec(
          execFileSync("/usr/bin/afinfo", [aiff], { encoding: "utf8" })
        )![1]
      );
      const variants: Array<[string, string[]]> = [
        ["speech.wav", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]],
        ["speech.m4a", ["-f", "m4af", "-d", "aac"]],
        ["speech.caf", ["-f", "caff", "-d", "aac"]],
        ["speech-pcm.caf", ["-f", "caff", "-d", "LEI16"]],
        ["speech.flac", ["-f", "flac", "-d", "flac"]]
      ];
      expect((await readMediaDuration(aiff))!.seconds).toBeCloseTo(expected, 2);
      for (const [name, args] of variants) {
        execFileSync("/usr/bin/afconvert", [...args, aiff, path.join(dir, name)]);
        // AAC adds encoder priming, so containers may report up to a few hundred ms more.
        expect(
          Math.abs((await readMediaDuration(path.join(dir, name)))!.seconds - expected),
          name
        ).toBeLessThan(0.3);
      }
    }
  );
});

describe("folder-wide transcription opt-in", () => {
  const previousHome = process.env.HOME;
  let configHome: string;

  beforeEach(async () => {
    configHome = await makeTempDir("mokun-media-home-");
    process.env.HOME = configHome; // the opt-in store lives in Mokun's config dir under HOME
    resetMediaTranscriptionCache();
  });
  afterEach(() => {
    process.env.HOME = previousHome;
    resetMediaTranscriptionCache();
  });

  it("plans the cost from durations and admits recordings to the index only after the opt-in", async () => {
    const folder = await makeTempDir("mokun-media-folder-");
    writeFileSync(path.join(folder, "Interview.wav"), wav(3));
    mkdirSync(path.join(folder, "Aufnahmen"));
    writeFileSync(path.join(folder, "Aufnahmen", "Meeting.m4a"), mp4(600, 4200));
    writeFileSync(path.join(folder, "Aufnahmen", "Memo.mp3"), mp3(383, 2048));
    mkdirSync(path.join(folder, "node_modules"));
    writeFileSync(path.join(folder, "node_modules", "chime.wav"), wav(1));
    writeFileSync(path.join(folder, "Notiz.txt"), "kein Audio");

    const plan = await planFolderTranscription(folder);
    expect(plan).toMatchObject({ enabled: false, files: 3, durationExact: true, truncated: false });
    expect(plan.durationSeconds).toBe(Math.round(3 + 7 + (383 * 1152) / 44_100));
    expect(plan.examples).toEqual(["Interview.wav", "Aufnahmen/Meeting.m4a", "Aufnahmen/Memo.mp3"]);
    expect(plan.available).toBe(plan.engine !== null);
    if (!plan.available) expect(plan.reason).toBeTruthy();
    expect(plan.estimatedSeconds).toBeGreaterThanOrEqual(3 * 1.5);

    const recording = path.join(folder, "Aufnahmen", "Meeting.m4a");
    const sources = [{ path: folder, kind: "read-only" as const }];
    expect(mediaTranscriptionEnabledFor(recording)).toBe(false);
    expect(shouldIndexFile(recording, 2_000, 1_000_000, "read-only")).toBe(false);
    expect(resolveCandidateForPath(recording, sources)).toBeNull();

    await setMediaTranscription(folder, true);
    expect((await planFolderTranscription(folder)).enabled).toBe(true);
    expect(shouldIndexFile(recording, 2_000, 1_000_000, "read-only")).toBe(true);
    expect(shouldIndexFile(recording, 900 * 1024 * 1024, 1_000_000, "read-only")).toBe(true); // long videos fit
    expect(resolveCandidateForPath(recording, sources)).toMatchObject({ path: recording });
    expect(shouldIndexFile(path.join(folder, "Notiz.txt"), 10, 1_000_000, "read-only")).toBe(true);
    const elsewhere = await makeTempDir("mokun-media-other-");
    expect(shouldIndexFile(path.join(elsewhere, "x.m4a"), 2_000, 1_000_000, "read-only")).toBe(
      false
    );

    // The opt-in survives a restart (read back from disk) and can be withdrawn.
    resetMediaTranscriptionCache();
    expect(mediaTranscriptionEnabledFor(recording)).toBe(true);
    await setMediaTranscription(folder, false);
    expect(mediaTranscriptionEnabledFor(recording)).toBe(false);
  });

  it.skipIf(process.platform !== "darwin")(
    "makes an opted-in folder's recordings searchable through the knowledge index",
    async () => {
      if (!(await getPlatformCapabilities()).transcribe.available) return;
      const folder = await makeTempDir("mokun-media-index-");
      const aiff = path.join(folder, "raw.aiff");
      execFileSync("/usr/bin/say", [
        "-v",
        "Anna",
        "-o",
        aiff,
        "Der Gesamtbetrag der Rechnung lag bei zweitausendvierhundertfünfzig Euro."
      ]);
      execFileSync("/usr/bin/afconvert", [
        "-f",
        "m4af",
        "-d",
        "aac",
        aiff,
        path.join(folder, "Besprechung.m4a")
      ]);
      execFileSync("/bin/rm", [aiff]);
      const { ProjectKnowledgeIndex } =
        await import("../../project-knowledge/project-knowledge-index.js");
      const index = new ProjectKnowledgeIndex({
        workspaceRoot: await makeTempDir("mokun-media-ws-"),
        embeddingsEnabled: false
      });
      const sources = [{ path: folder, kind: "read-only" as const, label: "Ordner" }];

      await index.sync(sources);
      expect(await index.search("Gesamtbetrag", 5)).toEqual([]); // nothing transcribed without the opt-in

      await setMediaTranscription(folder, true);
      await index.sync(sources);
      const hits = await index.search("Gesamtbetrag", 5);
      expect(hits[0]?.path.endsWith(`${path.sep}Besprechung.m4a`)).toBe(true);
      expect(hits[0]?.ref).toMatch(/^t=/);
    },
    180_000
  );
});
