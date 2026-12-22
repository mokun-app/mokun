// Soundtrack for the promo, synthesized from code: a lo-fi electric piano over a soft kit at
// 100 BPM, and foley that the timeline asks for — paper landing on the pile, a print landing,
// a key going down. No samples; one seeded generator, so the same cues give the same WAV.
// Loudness is set afterwards by `normalize` (EBU R128 loudnorm to −14 LUFS). The instruments are
// shared with the YouTube Shorts (marketing/youtube/audio.mjs).

import { spawnSync } from "node:child_process";

export const RATE = 48_000;
const BEAT = 0.6; // 100 BPM: every scene cut sits on this grid
const BAR = BEAT * 4;
// The bar grid starts one half bar early, so the first cut (3.6 s) lands on a downbeat.
const GRID = -1.2;

// Dmaj9 · Bm9 · Gmaj9 · A6/9sus — electric-piano voicings and bass roots (MIDI).
const CHORDS = [
  { root: 38, ep: [54, 57, 61, 64] },
  { root: 35, ep: [57, 61, 62, 66] },
  { root: 31, ep: [59, 62, 66, 69] },
  { root: 33, ep: [55, 59, 62, 64] }
];
const TONIC = { root: 38, ep: [54, 57, 61, 64, 69] };

export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const TAU = Math.PI * 2;

export function seeded(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

export function bus(samples) {
  return { left: new Float32Array(samples), right: new Float32Array(samples) };
}

function put(out, i, sample, pan) {
  if (i < 0 || i >= out.left.length) return;
  out.left[i] += sample * Math.cos((pan + 1) * (Math.PI / 4));
  out.right[i] += sample * Math.sin((pan + 1) * (Math.PI / 4));
}

/** One electric-piano note: two-operator FM with a decaying index and a short tine. */
export function epNote(out, { at, midi, length, gain, pan }) {
  const f = hz(midi);
  const from = Math.floor(at * RATE);
  const n = Math.floor((length + 0.5) * RATE);
  for (let k = 0; k < n; k++) {
    const t = k / RATE;
    const index = 1.6 * Math.exp(-t * 3.2) + 0.22;
    const mod = Math.sin(TAU * f * t) * index;
    const tine = Math.sin(TAU * f * 14 * t) * Math.exp(-t * 38) * 0.12;
    const body = Math.sin(TAU * f * t + mod) + tine;
    const env =
      clamp01(t / 0.004) * Math.exp(-t * 1.1) * (t > length ? Math.exp(-(t - length) * 9) : 1);
    const trem = 1 + 0.06 * Math.sin(TAU * 4.6 * t);
    put(out, from + k, body * env * trem * gain, pan);
  }
}

export function chordHit(out, chord, at, length, velocity) {
  chord.ep.forEach((midi, n) => {
    epNote(out, {
      at: at + n * 0.011,
      midi,
      length,
      gain: 0.07 * velocity,
      pan: (n / (chord.ep.length - 1) - 0.5) * 0.6
    });
  });
}

export function bassNote(out, at, midi, length, gain) {
  const f = hz(midi);
  const from = Math.floor(at * RATE);
  const n = Math.floor((length + 0.15) * RATE);
  for (let k = 0; k < n; k++) {
    const t = k / RATE;
    const env =
      clamp01(t / 0.01) * Math.exp(-t * 1.6) * (t > length ? Math.exp(-(t - length) * 25) : 1);
    const s = Math.tanh(1.4 * (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * 2 * f * t)));
    put(out, from + k, s * env * gain, 0);
  }
}

export function kick(out, at, gain) {
  const from = Math.floor(at * RATE);
  let phase = 0;
  for (let k = 0; k < 0.45 * RATE; k++) {
    const t = k / RATE;
    phase += (TAU * (46 + 74 * Math.exp(-t * 32))) / RATE;
    put(out, from + k, Math.sin(phase) * Math.exp(-t * 8.5) * clamp01(t / 0.002) * gain, 0);
  }
}

/** Filtered noise burst: `hp` 0..1 how much low end to remove, `decay` per second. */
export function noise(
  out,
  rnd,
  { at, length, gain, decay, hp, pan = 0, tone = 0, toneDecay = 40 }
) {
  const from = Math.floor(at * RATE);
  let prev = 0;
  let low = 0;
  for (let k = 0; k < length * RATE; k++) {
    const t = k / RATE;
    const white = rnd() * 2 - 1;
    low += (white - low) * 0.25;
    const x = hp * (white - prev) + (1 - hp) * low;
    prev = white;
    const body = tone ? Math.sin(TAU * tone * t) * Math.exp(-t * toneDecay) : 0;
    put(out, from + k, (x + body) * Math.exp(-t * decay) * clamp01(t / 0.001) * gain, pan);
  }
}

/** Paper landing on paper: a soft thump and a short slap. */
export function paper(out, rnd, at) {
  noise(out, rnd, { at, length: 0.16, gain: 0.32, decay: 26, hp: 0.15, tone: 92, toneDecay: 34 });
  noise(out, rnd, { at: at + 0.004, length: 0.06, gain: 0.09, decay: 70, hp: 0.9, pan: 0.2 });
}

/** A print landing: a dry tick. */
export function print(out, rnd, at) {
  noise(out, rnd, {
    at,
    length: 0.04,
    gain: 0.07,
    decay: 120,
    hp: 0.85,
    tone: 1400,
    toneDecay: 90
  });
}

export function key(out, rnd, at) {
  const pan = (rnd() - 0.5) * 0.3;
  noise(out, rnd, { at, length: 0.02, gain: 0.022 + rnd() * 0.01, decay: 220, hp: 0.7, pan });
}

/** Two cross-fed delay lines on the piano bus: a little room without a reverb. */
export function addSpace(out, beat = BEAT) {
  const taps = [Math.floor(beat * 0.75 * RATE), Math.floor(beat * 1.25 * RATE)];
  for (let i = taps[1]; i < out.left.length; i++) {
    out.left[i] += out.right[i - taps[0]] * 0.22;
    out.right[i] += out.left[i - taps[1]] * 0.2;
  }
}

export function toWav({ left, right }) {
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const scale = 0.89 / peak;
  const data = Buffer.alloc(left.length * 4);
  for (let i = 0; i < left.length; i++) {
    data.writeInt16LE(Math.round(left[i] * scale * 32767), i * 4);
    data.writeInt16LE(Math.round(right[i] * scale * 32767), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Two-pass EBU R128 loudnorm to −14 LUFS integrated, −2 dBTP (AAC adds up to a decibel): the level social and YouTube play at. */
export function normalize(wav, target) {
  const filter = "loudnorm=I=-14:TP=-2:LRA=11";
  const probe = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", wav, "-af", `${filter}:print_format=json`, "-f", "null", "-"],
    { encoding: "utf8" }
  );
  const json = probe.stderr.slice(probe.stderr.lastIndexOf("{"));
  const m = JSON.parse(json.slice(0, json.indexOf("}") + 1));
  const second = `${filter}:linear=true:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
  spawnSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    wav,
    "-af",
    second,
    "-ar",
    "48000",
    target
  ]);
}

/**
 * @param {number} duration seconds
 * @param {{kind: string, t: number, id?: string}[]} cues in output time: `cut` (with the
 *   scene id), `paper`, `print`, `key`
 */
export function synthesize(duration, cues) {
  const samples = Math.ceil(duration * RATE);
  const keys = bus(samples);
  const kit = bus(samples);
  const fx = bus(samples);
  const rnd = seeded(11);
  const cuts = cues.filter((c) => c.kind === "cut");
  const sceneAt = (t) => cuts.filter((c) => c.t <= t + 1e-6).at(-1)?.id ?? "";
  const kitFrom = cuts.find((c) => c.id !== "pile")?.t ?? 0;
  const endAt = cuts.find((c) => c.id === "end")?.t ?? duration;

  // Piano and bass on the bar grid until the end card; then one tonic chord that rings out.
  for (let bar = -1; GRID + bar * BAR < endAt; bar++) {
    const at = GRID + bar * BAR;
    const chord = CHORDS[((bar % 4) + 4) % 4];
    for (const [beat, velocity, length] of [
      [0, 1, BEAT * 2.2],
      [2.5, 0.55, BEAT * 1.2]
    ]) {
      const when = at + beat * BEAT;
      if (when >= 0 && when < endAt - 0.05) chordHit(keys, chord, when, length, velocity);
    }
    if (at + BAR > kitFrom) {
      for (const [beat, note, length] of [
        [0, chord.root, BEAT * 1.6],
        [2.5, chord.root + 12, BEAT * 0.4],
        [3.5, chord.root + 7, BEAT * 0.4]
      ]) {
        const when = at + beat * BEAT;
        if (when >= kitFrom && when < endAt - 0.05) bassNote(kit, when, note, length, 0.2);
      }
    }
  }
  chordHit(keys, TONIC, endAt, 3.2, 1.05);
  bassNote(kit, endAt, TONIC.root, 2.4, 0.22);

  // The kit: kick on 1 and 3, a soft rim on 2 and 4, swung eighth hats; the hats rest while
  // the local scene plays, so that scene sits a little quieter.
  for (let beat = 0; GRID + beat * BEAT < endAt; beat++) {
    const at = GRID + beat * BEAT;
    if (at < kitFrom - 1e-6) continue;
    const inBar = ((beat % 4) + 4) % 4;
    if (inBar === 0 || inBar === 2) kick(kit, at, 0.55);
    if (inBar === 3 && beat % 8 === 7) kick(kit, at + BEAT * 0.5, 0.3);
    if (inBar === 1 || inBar === 3) {
      noise(kit, rnd, {
        at,
        length: 0.12,
        gain: 0.1,
        decay: 34,
        hp: 0.6,
        tone: 190,
        toneDecay: 50
      });
    }
    if (sceneAt(at) !== "local") {
      noise(kit, rnd, { at, length: 0.05, gain: 0.028, decay: 90, hp: 1, pan: -0.25 });
      noise(kit, rnd, {
        at: at + BEAT * 0.58,
        length: 0.05,
        gain: 0.04,
        decay: 80,
        hp: 1,
        pan: 0.25
      });
    }
  }

  for (const cue of cues) {
    if (cue.kind === "paper") paper(fx, rnd, cue.t);
    else if (cue.kind === "print") print(fx, rnd, cue.t);
    else if (cue.kind === "key") key(fx, rnd, cue.t);
  }

  addSpace(keys);
  const out = bus(samples);
  const fadeIn = 0.04 * RATE;
  const fadeOut = 2.4 * RATE;
  for (let i = 0; i < samples; i++) {
    const gain = clamp01(i / fadeIn) * Math.min(1, ((samples - i) / fadeOut) ** 1.5);
    out.left[i] = Math.tanh((keys.left[i] + kit.left[i] + fx.left[i]) * 1.3) * gain;
    out.right[i] = Math.tanh((keys.right[i] + kit.right[i] + fx.right[i]) * 1.3) * gain;
  }
  return toWav(out);
}
