// Soundtrack for the Shorts: a stretch of the Short's piece (music.js) cut to loop, and a sound
// for everything that moves, in the key of that piece. The audio loops like the picture does:
// whatever still rings after the last beat is folded back onto the first.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  RATE,
  bus,
  hz,
  kick,
  noise,
  normalize,
  paper,
  print,
  seeded,
  toWav
} from "../promo-video/audio.mjs";
import { MUSIC } from "./music.js";

const TAU = Math.PI * 2;
const TAIL = 5; // seconds of ring-out that get folded back
const SEAM = 0.03; // seconds in which the end of the stretch gives way to the bar before its start
const MUSIC_LEVEL = 0.13; // RMS of the music before the mix is brought to −14 LUFS
const LEAD = 1; // seconds before a cue in which its sound may already begin
// How loud each sound is against the music's average, in dB.
const LEVELS = {
  key: -11,
  scan: -10,
  stroke: -9,
  clock: -8,
  rumble: -8,
  tick: -5,
  tap: -5,
  whoosh: -5,
  dive: -4,
  strike: -5,
  flip: -4,
  paper: -4,
  plug: -4,
  print: -3,
  pop: -3,
  ding: -2,
  dull: -2,
  stamp: 1,
  thud: 2
};
const SCALES = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] }; // no step clashes with a chord

/** Adds one sample at frame `i`, panned −1..1. */
function add(out, i, sample, pan = 0) {
  if (i < 0 || i >= out.left.length) return;
  out.left[i] += sample * Math.cos((pan + 1) * (Math.PI / 4));
  out.right[i] += sample * Math.sin((pan + 1) * (Math.PI / 4));
}

/** A wooden bar struck with a soft mallet; `bright` moves it toward a small bell. */
function mallet(out, at, midi, gain, { bright = 0, decay = 7, pan = 0 } = {}) {
  const f = hz(midi);
  const from = Math.floor(at * RATE);
  for (let k = 0; k < (5 / decay) * RATE; k++) {
    const t = k / RATE;
    const body = Math.sin(TAU * f * t) * Math.exp(-t * decay);
    const over = Math.sin(TAU * f * 3.98 * t) * Math.exp(-t * decay * 4) * (0.22 + bright * 0.3);
    const shine = bright * 0.25 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * decay * 1.6);
    add(out, from + k, (body + over + shine) * Math.min(1, t / 0.002) * gain, pan);
  }
}

/** Noise through a moving band-pass: `sweep` = [from Hz, to Hz], loudest at `peak` (0..1). */
function sweep(out, rnd, { at, length, band, gain, q = 0.5, peak = 0.6, pan = [0, 0], grit = 0 }) {
  const from = Math.floor(at * RATE);
  const n = Math.floor(length * RATE);
  let low = 0;
  let mid = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const f = 2 * Math.sin((Math.PI * band[0] * (band[1] / band[0]) ** p) / RATE);
    const high = rnd() * 2 - 1 - low - q * mid;
    mid += f * high;
    low += f * mid;
    const swell = p < peak ? (p / peak) ** 2 : ((1 - p) / (1 - peak)) ** 1.6;
    const rough = grit ? 1 - grit * (0.5 + 0.5 * Math.sin(TAU * 31 * (k / RATE) + rnd())) : 1;
    add(out, from + k, mid * swell * rough * gain, pan[0] + (pan[1] - pan[0]) * p);
  }
}

/** A sine that slides from one pitch to another. */
function slide(out, at, [f0, f1], length, gain, pan = 0) {
  const from = Math.floor(at * RATE);
  const n = Math.floor(length * RATE);
  let phase = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    phase += (TAU * f0 * (f1 / f0) ** Math.sqrt(p)) / RATE;
    add(out, from + k, Math.sin(phase) * Math.min(1, k / 90) * (1 - p) ** 1.5 * gain, pan);
  }
}

/** One foley sound per cue kind. `tone(n)` is the n-th note of the piece's own scale. */
const SOUNDS = {
  key: ({ out, rnd, at }) =>
    noise(out, rnd, {
      at,
      length: 0.03,
      gain: 0.07 + rnd() * 0.03,
      decay: 150,
      hp: 0.6,
      tone: 700,
      toneDecay: 160,
      pan: (rnd() - 0.5) * 0.4
    }),
  paper: ({ out, rnd, at }) => paper(out, rnd, at),
  print: ({ out, rnd, at }) => {
    print(out, rnd, at);
    noise(out, rnd, { at, length: 0.09, gain: 0.16, decay: 40, hp: 0.1, tone: 130, toneDecay: 40 });
  },
  thud: ({ out, rnd, at }) => {
    kick(out, at, 0.42);
    noise(out, rnd, { at, length: 0.1, gain: 0.12, decay: 40, hp: 0.2 });
  },
  stamp: ({ out, rnd, at }) => {
    noise(out, rnd, {
      at,
      length: 0.14,
      gain: 0.26,
      decay: 30,
      hp: 0.12,
      tone: 105,
      toneDecay: 28
    });
    print(out, rnd, at + 0.008);
  },
  tap: ({ out, rnd, at }) =>
    noise(out, rnd, {
      at,
      length: 0.05,
      gain: 0.15,
      decay: 80,
      hp: 0.35,
      tone: 420,
      toneDecay: 70
    }),
  dull: ({ out, at }) => slide(out, at, [170, 95], 0.2, 0.17),
  whoosh: ({ out, rnd, at, beat }) =>
    sweep(out, rnd, { at, length: beat * 1.1, band: [260, 2600], gain: 0.16, pan: [-0.5, 0.5] }),
  dive: ({ out, rnd, at, beat }) => {
    sweep(out, rnd, { at, length: beat * 2, band: [3200, 160], gain: 0.2, peak: 0.45 });
    slide(out, at + beat * 0.2, [330, 62], beat * 1.8, 0.11);
  },
  stroke: ({ out, rnd, at, beat }) =>
    sweep(out, rnd, {
      at,
      length: beat * 0.7,
      band: [2600, 4200],
      gain: 0.2,
      q: 0.8,
      peak: 0.3,
      grit: 0.7,
      pan: [-0.35, 0.35]
    }),
  strike: ({ out, rnd, at }) =>
    sweep(out, rnd, {
      at,
      length: 0.2,
      band: [1800, 5200],
      gain: 0.13,
      q: 0.7,
      peak: 0.25,
      grit: 0.4,
      pan: [-0.3, 0.3]
    }),
  scan: ({ out, rnd, at, beat }) =>
    sweep(out, rnd, { at, length: beat * 1.6, band: [900, 3400], gain: 0.13, q: 0.12, peak: 0.5 }),
  rumble: ({ out, rnd, at, beat }) => {
    sweep(out, rnd, {
      at,
      length: beat * 1.7,
      band: [110, 420],
      gain: 1.5,
      q: 0.35,
      peak: 0.85,
      grit: 0.45
    });
  },
  pop: ({ out, rnd, at, tone, n = 0 }) => {
    slide(out, at, [hz(tone(n)) * 0.55, hz(tone(n))], 0.11, 0.24);
    noise(out, rnd, { at, length: 0.015, gain: 0.05, decay: 200, hp: 0.8 });
  },
  plug: ({ out, rnd, at }) => {
    noise(out, rnd, {
      at,
      length: 0.03,
      gain: 0.12,
      decay: 160,
      hp: 0.6,
      tone: 900,
      toneDecay: 120
    });
    noise(out, rnd, {
      at: at + 0.045,
      length: 0.05,
      gain: 0.16,
      decay: 90,
      hp: 0.3,
      tone: 260,
      toneDecay: 60
    });
  },
  tick: ({ out, at, tone, n = 0 }) =>
    mallet(out, at, tone(n) + 12, 0.13, { bright: 0.7, decay: 6 }),
  ding: ({ out, at, tone }) => {
    mallet(out, at, tone(2) + 12, 0.13, { bright: 1, decay: 3.2, pan: -0.15 });
    mallet(out, at + 0.09, tone(4) + 12, 0.13, { bright: 1, decay: 2.8, pan: 0.15 });
  },
  clock: ({ out, rnd, at, b }) =>
    noise(out, rnd, {
      at,
      length: 0.05,
      gain: 0.13,
      decay: 110,
      hp: 0.5,
      tone: Math.round(b * 2) % 2 ? 1150 : 860,
      toneDecay: 95,
      pan: 0.1
    }),
  flip: ({ out, rnd, at }) =>
    noise(out, rnd, { at, length: 0.05, gain: 0.2, decay: 70, hp: 0.45, tone: 310, toneDecay: 60 })
};

/** The Short's stretch of its piece, `loop` frames long, running from its end into its start. */
function music(track, loop) {
  const out = bus(loop);
  const file = fileURLToPath(new URL(`music/${track.file}.mp3`, import.meta.url));
  if (!existsSync(file)) {
    console.warn(`${track.title}: music/${track.file}.mp3 is missing, effects only`);
    return out;
  }
  const seam = Math.round(SEAM * RATE);
  const run = spawnSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file, "-ss", String(track.from - SEAM)],
      ...["-t", String(loop / RATE + SEAM), "-ac", "2", "-ar", String(RATE), "-f", "f32le", "-"]
    ],
    { maxBuffer: 1 << 28 }
  );
  if (run.status !== 0) throw new Error(`${file}: ${run.stderr}`);
  const pcm = new Float32Array(Uint8Array.from(run.stdout).buffer);
  let power = 0;
  for (let i = 0; i < loop; i++) {
    // The last `seam` frames fade into the ones that lead up to the start.
    const into = Math.max(0, (i - (loop - seam)) / seam);
    ["left", "right"].forEach((side, channel) => {
      const body = pcm[(i + seam) * 2 + channel] ?? 0;
      const lead = into > 0 ? pcm[(i - loop + seam) * 2 + channel] : 0;
      const v = body * Math.cos((into * Math.PI) / 2) + lead * Math.sin((into * Math.PI) / 2);
      out[side][i] = v;
      power += v * v;
    });
  }
  const gain = MUSIC_LEVEL / Math.sqrt(power / (loop * 2));
  for (const side of ["left", "right"]) for (let i = 0; i < loop; i++) out[side][i] *= gain;
  return out;
}

/** The loudest 40 ms of a sound, as RMS. */
function loudest({ left, right }) {
  const n = Math.round(0.04 * RATE);
  let best = 0;
  for (let from = 0; from + n <= left.length; from += n / 2) {
    let sum = 0;
    for (let i = from; i < from + n; i++) sum += left[i] ** 2 + right[i] ** 2;
    best = Math.max(best, sum);
  }
  return Math.sqrt(best / (n * 2)) || 1;
}

/** Writes the finished track of one Short, at −14 LUFS and exactly one loop long. */
export function soundtrack({ id, seconds, beats, cues }, target) {
  const track = MUSIC[id];
  const beat = seconds / beats;
  const loop = Math.round(seconds * RATE);
  const fx = bus(loop + TAIL * RATE);
  const rnd = seeded(11);
  const [tonic, mode] = track.key;
  // Upwards from the octave above middle C, where the pops are heard over the band.
  const tone = (n) =>
    72 + tonic - (tonic > 6 ? 12 : 0) + SCALES[mode][n % 5] + 12 * Math.floor(n / 5);
  for (const cue of cues) {
    const sound = SOUNDS[cue.kind];
    if (!sound) throw new Error(`${id}: no sound for "${cue.kind}"`);
    // On its own first, so its loudest moment can be set against the band.
    const alone = bus((LEAD + TAIL) * RATE);
    sound({ out: alone, rnd, at: LEAD, beat, tone, b: cue.b, n: cue.n });
    const gain = (MUSIC_LEVEL * 10 ** (LEVELS[cue.kind] / 20)) / loudest(alone);
    const shift = Math.round((cue.b * beat - LEAD) * RATE);
    for (const side of ["left", "right"])
      for (let i = Math.max(0, -shift); i < alone[side].length; i++)
        if (i + shift < fx[side].length) fx[side][i + shift] += alone[side][i] * gain;
  }
  const out = music(track, loop);
  for (const side of ["left", "right"]) {
    for (let i = 0; i < loop + TAIL * RATE; i++) out[side][i % loop] += fx[side][i];
    for (let i = 0; i < loop; i++) out[side][i] = Math.tanh(out[side][i] * 1.2);
  }
  const raw = `${target}.raw.wav`;
  writeFileSync(raw, toWav(out));
  normalize(raw, target);
  rmSync(raw);
}
