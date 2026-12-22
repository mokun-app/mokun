// Soundtrack for the Shorts: the promo's electric piano and soft kit, one key and one groove per
// Short, and a sound for everything that moves. No samples, and the same cues give the same file.
// The audio loops like the picture does: whatever still rings after the last beat is folded
// back onto the first.
import { rmSync, writeFileSync } from "node:fs";
import {
  RATE,
  addSpace,
  bassNote,
  bus,
  chordHit,
  epNote,
  hz,
  kick,
  noise,
  normalize,
  paper,
  print,
  seeded,
  toWav
} from "../promo-video/audio.mjs";

const TAU = Math.PI * 2;
const TAIL = 5; // seconds of ring-out that get folded back

const c = (root, ...ep) => ({ root, ep });

// Patterns are sixteenths of one bar. `drums` = beat the kit comes in, `rest` = beats it stays out.
// `tune` is a two-bar phrase, [beat, note]; `home` and `turn` are the end card's two chords.
const TRACKS = {
  // The promo's own chords in D: this is the Short that introduces Mokun.
  local: {
    chords: [
      c(38, 54, 57, 61, 64),
      c(35, 57, 61, 62, 66),
      c(31, 59, 62, 66, 69),
      c(33, 55, 59, 62, 64)
    ],
    home: c(38, 54, 57, 61, 64, 69),
    turn: c(33, 55, 59, 62, 66),
    logo: 74,
    comp: [
      [0, 1, 2.2],
      [2.5, 0.55, 1.2]
    ],
    bass: [
      [0, 0, 1.6],
      [2.5, 12, 0.4],
      [3.5, 7, 0.4]
    ],
    kick: "x.......x.....x.",
    rim: "....x.......x...",
    hat: "x.x.x.x.x.x.x.x.",
    swing: 0.16,
    drums: 4,
    rest: [[13.4, 15]],
    tune: [
      [0.5, 78],
      [1, 81],
      [1.5, 78],
      [3, 76],
      [4.5, 74],
      [5, 76],
      [6.5, 71],
      [7, 74]
    ]
  },
  // F, short chords and a shaker: paper going through a machine.
  receipts: {
    chords: [
      c(41, 57, 60, 64, 67),
      c(38, 53, 57, 60, 64),
      c(31, 58, 62, 65, 69),
      c(36, 58, 62, 65, 69)
    ],
    home: c(29, 57, 60, 64, 67, 72),
    turn: c(36, 58, 62, 65, 69),
    logo: 77,
    comp: [
      [0, 0.9, 0.5],
      [1.5, 0.7, 0.35],
      [2.5, 0.8, 0.9]
    ],
    bass: [
      [0, 0, 0.6],
      [1.5, 0, 0.35],
      [2, 7, 0.5],
      [3.5, 12, 0.3]
    ],
    kick: "x.....x...x.....",
    rim: "....x.......x...",
    hat: "x.xxx.xxx.xxx.xx",
    swing: 0.1,
    drums: 0,
    rest: [[8.5, 10.6]],
    tune: [
      [0, 72],
      [0.75, 74],
      [1.5, 77],
      [2.5, 76],
      [4, 74],
      [4.75, 72],
      [5.5, 69],
      [6.5, 72]
    ]
  },
  // E minor until the tests pass, then its major neighbour.
  code: {
    chords: [
      c(40, 55, 59, 62, 66),
      c(36, 52, 55, 59, 62),
      c(33, 55, 59, 60, 64),
      c(35, 54, 57, 61, 64)
    ],
    home: c(31, 59, 62, 66, 69, 74),
    turn: c(38, 55, 60, 64, 69),
    logo: 79,
    comp: [
      [0, 0.9, 1.4],
      [1.75, 0.5, 0.5],
      [3, 0.6, 0.8]
    ],
    bass: [
      [0, 0, 0.7],
      [1, 0, 0.3],
      [1.75, 12, 0.3],
      [3, 7, 0.7]
    ],
    kick: "x...x...x...x...",
    rim: "....x.......x...",
    hat: "..x...x...x.x.x.",
    swing: 0.04,
    drums: 4,
    rest: [[11.6, 13.4]],
    tune: [
      [0, 76],
      [0.5, 79],
      [1, 83],
      [1.75, 79],
      [4, 74],
      [4.5, 78],
      [5, 81],
      [5.75, 78]
    ]
  },
  // C, nothing but slow chords and the clock until eight; then the day starts.
  monday: {
    chords: [
      c(36, 52, 55, 59, 62),
      c(33, 55, 59, 60, 64),
      c(29, 57, 60, 64, 67),
      c(31, 53, 57, 60, 64)
    ],
    home: c(36, 55, 59, 62, 64, 71),
    turn: c(31, 53, 57, 60, 64),
    logo: 72,
    comp: [
      [0, 0.95, 2.6],
      [3, 0.45, 0.8]
    ],
    bass: [
      [0, 0, 1.4],
      [2.5, 7, 0.4],
      [3, 12, 0.7]
    ],
    kick: "x.........x.....",
    rim: "....x.......x..x",
    hat: "x.x.x.x.x.x.x.x.",
    swing: 0.2,
    drums: 6,
    rest: [[19.9, 20.9]],
    tune: [
      [0, 76],
      [1, 79],
      [1.5, 81],
      [2.5, 79],
      [4, 76],
      [5, 74],
      [5.5, 72],
      [6.5, 74]
    ]
  },
  // G, a bossa: the crew is made of coffees.
  crew: {
    chords: [
      c(31, 54, 59, 62, 69),
      c(40, 55, 59, 62, 66),
      c(33, 55, 60, 64, 71),
      c(38, 54, 60, 64, 69)
    ],
    home: c(31, 54, 59, 62, 66, 69),
    turn: c(38, 54, 60, 64, 69),
    logo: 79,
    comp: [
      [0, 0.9, 0.7],
      [1.5, 0.7, 0.4],
      [2.5, 0.75, 0.5],
      [3.5, 0.5, 0.4]
    ],
    bass: [
      [0, 0, 1.2],
      [1.5, 7, 0.4],
      [2, 7, 1.2],
      [3.5, 0, 0.4]
    ],
    kick: "x.....x.x.....x.",
    rim: "x..x..x...x..x..",
    hat: "x.xxx.xxx.xxx.xx",
    swing: 0,
    drums: 4,
    rest: [[15.9, 17]],
    tune: [
      [0.5, 74],
      [1, 76],
      [1.5, 79],
      [3, 78],
      [4.5, 76],
      [5, 74],
      [5.5, 71],
      [7, 74]
    ]
  }
};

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

/** One foley sound per cue kind. `tone(n)` is the n-th note of the Short's own chord. */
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

function music({ track, beat, beats, keys, kit, rnd }) {
  const END = 27.6; // the cup lands on the end card
  const quiet = (b) =>
    b < track.drums || track.rest.some(([a, z]) => b >= a && b < z) || (b >= 26.5 && b < END);
  const kicks = [];
  for (let bar = 0; bar < beats / 4; bar++) {
    const chord = track.chords[bar % track.chords.length];
    for (const [b, velocity, length] of track.comp) {
      if (bar * 4 + b < 27) chordHit(keys, chord, (bar * 4 + b) * beat, length * beat, velocity);
    }
    for (const [b, up, length] of track.bass) {
      const when = bar * 4 + b;
      if (when < 26.5 && !quiet(when))
        bassNote(kit, when * beat, chord.root + up, length * beat, 0.2);
    }
    for (let step = 0; step < 16; step++) {
      const b =
        bar * 4 +
        step / 4 +
        (step % 4 === 2 ? track.swing * 0.5 : step % 2 ? track.swing * 0.25 : 0);
      if (quiet(b)) continue;
      const at = b * beat;
      const light = b >= END; // only the hats keep going under the end card, into the next round
      if (track.kick[step] === "x" && !light) {
        kick(kit, at, step === 0 ? 0.55 : 0.42);
        kicks.push(at);
      }
      if (track.rim[step] === "x" && !light)
        noise(kit, rnd, {
          at,
          length: 0.12,
          gain: 0.085,
          decay: 34,
          hp: 0.6,
          tone: 190,
          toneDecay: 50
        });
      if (track.hat[step] === "x")
        noise(kit, rnd, {
          at,
          length: 0.05,
          gain: (step % 4 ? 0.026 : 0.038) * (light ? 0.7 : 1),
          decay: 85,
          hp: 1,
          pan: step % 4 ? 0.25 : -0.2
        });
    }
  }
  // The phrase plays twice in the middle, the second time an answer an octave below the first.
  for (const [b, note] of track.tune) {
    mallet(keys, (8 + b) * beat, note, 0.06, { pan: 0.2 });
    mallet(keys, (16 + b) * beat, note, 0.06, { pan: -0.2 });
    epNote(keys, { at: (16 + b) * beat, midi: note - 12, length: 0.3, gain: 0.03, pan: 0.2 });
  }
  // The same four notes sign off every Short.
  chordHit(keys, track.home, END * beat, beat * 2.1, 1.1);
  bassNote(kit, END * beat, track.home.root, beat * 2, 0.22);
  kick(kit, END * beat, 0.5);
  [
    [0.4, 0],
    [0.9, 7],
    [1.15, 5],
    [1.65, 12]
  ].forEach(([b, up]) =>
    mallet(keys, (END + b) * beat, track.logo + up, 0.09, { bright: 0.5, decay: 4 })
  );
  chordHit(keys, track.turn, 30 * beat, beat * 1.6, 0.75);
  return kicks;
}

/** The piano steps back for a moment under each kick. */
function duck(out, kicks) {
  const gain = new Float32Array(out.left.length).fill(1);
  for (const at of kicks) {
    const from = Math.floor(at * RATE);
    for (let k = 0; k < 0.3 * RATE && from + k < gain.length; k++) {
      const t = k / RATE;
      gain[from + k] = Math.min(
        gain[from + k],
        1 - 0.32 * Math.min(1, t / 0.004) * Math.exp(-t * 11)
      );
    }
  }
  for (let i = 0; i < gain.length; i++) {
    out.left[i] *= gain[i];
    out.right[i] *= gain[i];
  }
}

/** Writes the finished track of one Short, at −14 LUFS and exactly one loop long. */
export function soundtrack({ id, seconds, beats, cues }, target) {
  const track = TRACKS[id];
  const beat = seconds / beats;
  const loop = Math.round(seconds * RATE);
  const [keys, kit, fx] = [0, 1, 2].map(() => bus(loop + TAIL * RATE));
  const rnd = seeded(11);

  const kicks = music({ track, beat, beats, keys, kit, rnd });
  const scale = [...track.home.ep.slice(0, 4), ...track.home.ep.slice(0, 4).map((n) => n + 12)];
  const tone = (n) => scale[n % scale.length] + 12;
  for (const cue of cues) {
    const sound = SOUNDS[cue.kind];
    if (!sound) throw new Error(`${id}: no sound for "${cue.kind}"`);
    sound({ out: fx, rnd, at: cue.b * beat, beat, tone, b: cue.b, n: cue.n });
  }

  duck(keys, kicks);
  addSpace(keys, beat);
  const out = bus(loop);
  for (const side of ["left", "right"]) {
    for (let i = 0; i < loop + TAIL * RATE; i++) {
      out[side][i % loop] += keys[side][i] + kit[side][i] + fx[side][i];
    }
    for (let i = 0; i < loop; i++) out[side][i] = Math.tanh(out[side][i] * 1.35);
  }
  const raw = `${target}.raw.wav`;
  writeFileSync(raw, toWav(out));
  normalize(raw, target);
  rmSync(raw);
}
