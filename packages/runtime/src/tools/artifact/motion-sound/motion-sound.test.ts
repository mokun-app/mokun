import { describe, expect, it } from "vitest";

import { RATE, undb } from "./dsp.js";
import { renderMotionSoundtrack, SFX_NAMES, type MotionSoundtrackInput } from "./index.js";
import { planMusic } from "./plan.js";
import { loudness } from "./track.js";

interface Decoded {
  rate: number;
  frames: number;
  L: Float32Array;
  R: Float32Array;
}

function decode(wav: Buffer): Decoded {
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
  expect(wav.readUInt16LE(22)).toBe(2);
  expect(wav.readUInt16LE(34)).toBe(16);
  const frames = wav.readUInt32LE(40) / 4;
  expect(wav.length).toBe(44 + frames * 4);
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    L[i] = wav.readInt16LE(44 + i * 4) / 32768;
    R[i] = wav.readInt16LE(46 + i * 4) / 32768;
  }
  return { rate: wav.readUInt32LE(24), frames, L, R };
}

const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Seconds of the first sample louder than `fraction` of the loudest one. */
function onset(x: Float32Array, rate: number, fraction = 0.02): number {
  const limit = peak(x) * fraction;
  const i = x.findIndex((v) => Math.abs(v) > limit);
  return i / rate;
}

function rms(x: Float32Array, rate: number, from: number, to: number): number {
  let e = 0;
  const a = Math.round(from * rate);
  const z = Math.round(to * rate);
  for (let i = a; i < z; i++) e += x[i]! * x[i]!;
  return Math.sqrt(e / Math.max(1, z - a));
}

const SCENES = [
  { id: "open", at: 0 },
  { id: "build", at: 4 },
  { id: "reveal", at: 8 },
  { id: "close", at: 12 }
];

const FILM: MotionSoundtrackInput = {
  duration: 14,
  scenes: SCENES,
  sounds: [
    { name: "whoosh", at: 3.8 },
    { name: "pop", at: 4.2, pan: -0.5 },
    { name: "impact", at: 8, gain: 0.9 },
    { name: "chime", at: 12.5 }
  ],
  score: { style: "pulse", drop: "reveal", ending: "ring" }
};

describe("renderMotionSoundtrack", () => {
  it("renders the same bytes for the same input", () => {
    const a = renderMotionSoundtrack(FILM);
    const b = renderMotionSoundtrack(structuredClone(FILM));
    expect(a.wav.equals(b.wav)).toBe(true);
    expect(a.energy).toEqual(b.energy);
  });

  it("renders a written score deterministically too", () => {
    const abc =
      "X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:Am\nV:1 inst=piano\n!mark:open! A B c d | !mark:build! e4 |]\nV:2 inst=strings\n[Ace]8 |]";
    const input: MotionSoundtrackInput = {
      duration: 6,
      scenes: [
        { id: "open", at: 0 },
        { id: "build", at: 2 }
      ],
      sounds: [],
      score: { abc }
    };
    const a = renderMotionSoundtrack(input);
    expect(a.wav.equals(renderMotionSoundtrack(input).wav)).toBe(true);
    expect(a.warnings).toEqual([]);
    expect(peak(decode(a.wav).L)).toBeGreaterThan(0.1);
  });

  it("gives duration times sample rate frames at the requested rate", () => {
    const d = decode(renderMotionSoundtrack({ ...FILM, duration: 3.5, score: null }).wav);
    expect(d.rate).toBe(RATE);
    expect(d.frames).toBe(Math.round(3.5 * RATE));
    const low = decode(
      renderMotionSoundtrack({ ...FILM, duration: 3.5, score: null, sampleRate: 44100 }).wav
    );
    expect(low.rate).toBe(44100);
    expect(low.frames).toBe(Math.round(3.5 * 44100));
  });

  it("starts a sound effect on its time", () => {
    for (const at of [0.5, 1.25, 2.0]) {
      const r = renderMotionSoundtrack({
        duration: 3,
        scenes: [],
        sounds: [{ name: "hit", at }],
        score: null
      });
      const d = decode(r.wav);
      expect(Math.abs(onset(d.L, d.rate) - at)).toBeLessThan(0.005);
    }
  });

  it("lands the end of a swell on its time", () => {
    const at = 2;
    const r = renderMotionSoundtrack({
      duration: 4,
      scenes: [],
      sounds: [{ name: "riser", at }],
      score: null
    });
    const d = decode(r.wav);
    expect(onset(d.L, d.rate, 0.01)).toBeLessThan(at - 0.4);
    expect(rms(d.L, d.rate, at - 0.1, at)).toBeGreaterThan(
      rms(d.L, d.rate, at + 0.05, at + 0.5) * 3
    );
  });

  it("pans a sound to one side", () => {
    const d = decode(
      renderMotionSoundtrack({
        duration: 2,
        scenes: [],
        sounds: [{ name: "pop", at: 0.5, pan: -1 }],
        score: null
      }).wav
    );
    expect(peak(d.L)).toBeGreaterThan(0.05);
    expect(peak(d.R)).toBeLessThan(peak(d.L) * 0.05);
  });

  it("is silent without a score and without sounds", () => {
    const r = renderMotionSoundtrack({ duration: 2, scenes: SCENES, sounds: [], score: null });
    const d = decode(r.wav);
    expect(peak(d.L)).toBe(0);
    expect(peak(d.R)).toBe(0);
    expect(Math.max(...r.energy)).toBeLessThan(-100);
    expect(r.warnings).toEqual([]);
  });

  it("masters a scored film to the target loudness under the ceiling", () => {
    const d = decode(renderMotionSoundtrack(FILM).wav);
    expect(Math.abs(loudness(d.L, d.R) - -14)).toBeLessThan(1);
    expect(Math.max(peak(d.L), peak(d.R))).toBeLessThanOrEqual(undb(-1.5) + 1e-3);
  });

  it("reports one energy value per scene that rises toward the drop", () => {
    const r = renderMotionSoundtrack(FILM);
    expect(r.energy).toHaveLength(SCENES.length);
    expect(r.energy.every(Number.isFinite)).toBe(true);
    expect(r.energy[2]!).toBeGreaterThan(r.energy[0]!);
  });

  it("takes a breath before the drop and plays the full band on it", () => {
    const film: MotionSoundtrackInput = {
      duration: 12,
      scenes: SCENES.slice(0, 3),
      sounds: [],
      score: { style: "pulse", bpm: 120, drop: "reveal" }
    };
    const d = decode(renderMotionSoundtrack(film).wav);
    const breath = rms(d.L, d.rate, 7.55, 7.95);
    const before = rms(d.L, d.rate, 6.5, 7.4);
    const after = rms(d.L, d.rate, 8.05, 8.9);
    expect(breath).toBeLessThan(before * 0.25);
    expect(after).toBeGreaterThan(before);
  });

  it("warns about unknown sounds, styles and endings and still renders", () => {
    const r = renderMotionSoundtrack({
      duration: 3,
      scenes: [],
      sounds: [
        { name: "kazoo", at: 1 },
        { name: "pop", at: 1 }
      ],
      score: { style: "polka", ending: "fadeout" }
    });
    expect(r.warnings.some((w) => w.includes("kazoo"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("polka"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("fadeout"))).toBe(true);
    expect(peak(decode(r.wav).L)).toBeGreaterThan(0.05);
  });

  it("returns an empty file and a warning for a film without duration", () => {
    const r = renderMotionSoundtrack({ duration: 0, scenes: [], sounds: [], score: null });
    expect(decode(r.wav).frames).toBe(0);
    expect(r.warnings).toHaveLength(1);
  });

  it("knows every effect of the sound-hit vocabulary", () => {
    expect(SFX_NAMES).toEqual(
      expect.arrayContaining([
        "pop",
        "thud",
        "whoosh",
        "hit",
        "glitch",
        "subdrop",
        "impact",
        "riser"
      ])
    );
    for (const name of SFX_NAMES) {
      const d = decode(
        renderMotionSoundtrack({
          duration: 2.5,
          scenes: [],
          sounds: [{ name, at: 1.5 }],
          score: null
        }).wav
      );
      expect(peak(d.L) + peak(d.R), name).toBeGreaterThan(0.05);
    }
  });
});

describe("planMusic", () => {
  it("starts a section on every scene and flags the drop", () => {
    const warnings: string[] = [];
    const plan = planMusic(
      { style: "funk", drop: "reveal", ending: "button" },
      SCENES,
      14,
      warnings
    );
    expect(warnings).toEqual([]);
    expect(plan.sections.map((s) => s.t)).toEqual([0, 4, 8, 12]);
    expect(plan.sections.map((s) => s.id)).toEqual(["open", "build", "reveal", "close"]);
    expect(plan.drop).toBe(8);
    expect(plan.sections[2]!.energy).toBe(1);
    expect(plan.ending).toBe("button");
    expect(plan.end).toBe(12);
  });

  it("picks a tempo that puts the cuts near the eighth-note grid", () => {
    const warnings: string[] = [];
    const plan = planMusic({ style: "pulse" }, SCENES, 14, warnings);
    expect(plan.bpm).toBeGreaterThanOrEqual(116);
    expect(plan.bpm).toBeLessThanOrEqual(124);
    expect(plan.gridError).toBeLessThan(0.05);
  });

  it("resolves a product to one of its directions by the film's scenes", () => {
    const warnings: string[] = [];
    const a = planMusic({ style: "devtool" }, SCENES, 14, warnings);
    const b = planMusic({ style: "devtool" }, SCENES, 14, warnings);
    expect(["pulse", "lofi", "synthwave"]).toContain(a.style);
    expect(b.style).toBe(a.style);
  });
});
