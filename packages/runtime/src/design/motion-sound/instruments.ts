// The instrument and drum tables: every name a style, a score voice or a sound effect can ask for,
// as a recipe over the models in voices.ts. Only synthesized voices exist; a name without a recipe
// plays as the nearest family or the electric piano.
import {
  RATE,
  TAU,
  biquad,
  decay,
  drive,
  env,
  glide,
  mix,
  noise,
  osc,
  partials,
  rng,
  samples,
  shape,
  sinp,
  vibrato,
  type Partial3,
  type Rand,
  type Sig
} from "./dsp.js";
import {
  ensemble,
  flute,
  ks,
  metal,
  padNote,
  piano,
  rhodes,
  sub808,
  synth,
  type SynthOptions
} from "./voices.js";

/** frequency Hz, length s, velocity 0..1, rng, previous bass frequency for a slide. */
export type Instrument = (
  f: number,
  sec: number,
  vel: number,
  r: Rand,
  from?: number | null
) => Sig;
export type Drum = (r: Rand, vel?: number) => Sig;

const struck =
  (list: readonly Partial3[], att: number): Instrument =>
  (f, sec) =>
    partials(f, sec, list, att);

const pluckPartials: Partial3[] = [1, 2, 3, 4, 5, 6, 7].map(
  (k) => [k, 1 / Math.pow(k, 1.9), 0.5 / Math.pow(k, 0.9)] as const
);

const epiano: Instrument = (f, sec) => {
  const n = samples(sec);
  const o = new Float32Array(n);
  let pc = 0;
  let pm = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const index = 1.4 * Math.exp(-t / 0.25);
    pm += f / RATE;
    pc += f / RATE;
    o[i] =
      (sinp(pc + (index * sinp(pm)) / TAU) + 0.18 * sinp(2 * pc)) *
      Math.exp(-t / 0.9) *
      Math.min(1, t / 0.004);
  }
  return o;
};

const pair = (f: number, sec: number, o: SynthOptions, detune: number, gain: number): Sig =>
  mix([synth(f, sec, o)], [synth(f * detune, sec, o), gain]);

const ens =
  (o: Parameters<typeof ensemble>[2], secCap = Infinity): Instrument =>
  (f, sec, _v, r) =>
    ensemble(f, Math.min(sec, secCap), o, r);

export const INSTRUMENTS: Record<string, Instrument> = {
  epiano,
  pluck: struck(pluckPartials, 0.006),
  bell: struck(
    [
      [1, 1, 1.1],
      [2, 0.42, 0.6],
      [3, 0.2, 0.35],
      [4.07, 0.1, 0.22],
      [5.4, 0.05, 0.12]
    ],
    0.002
  ),
  marimba: struck(
    [
      [1, 1, 0.38],
      [3.93, 0.28, 0.08],
      [9.2, 0.08, 0.03]
    ],
    0.002
  ),
  kalimba: struck(
    [
      [1, 1, 0.7],
      [5.4, 0.22, 0.05],
      [2.01, 0.12, 0.3]
    ],
    0.003
  ),
  glass: struck(
    [
      [1, 1, 1.4],
      [2.32, 0.35, 0.6],
      [4.25, 0.15, 0.3],
      [6.63, 0.06, 0.15]
    ],
    0.003
  ),
  glock: struck(
    [
      [1, 1, 1.6],
      [2.76, 0.32, 0.5],
      [5.4, 0.14, 0.2],
      [8.93, 0.06, 0.08]
    ],
    0.001
  ),
  piano: (f, sec, v, r) => piano(f, sec, v, r),
  rhodes: (f, sec, v) => rhodes(f, sec, v, 0.35),
  guitar: (f, sec, v, r) => ks(f, sec, { bright: 0.45 + 0.3 * v, keep: 0.9975 }, r),
  uke: (f, sec, _v, r) => ks(f, sec, { bright: 0.7, keep: 0.993 }, r),
  harp: (f, sec, _v, r) => ks(f, sec, { bright: 0.4, keep: 0.9985 }, r),
  pizz: (f, sec, v, r) =>
    biquad(ks(f, Math.min(sec, 0.6), { bright: 0.3 + 0.2 * v, keep: 0.982 }, r), "lp", 2600),
  guzheng: (f, sec, _v, r) =>
    ks(f, sec, { bright: 0.8, keep: 0.9988, bend: vibrato(0.004, 5, 0.18) }, r),
  pad: (f, sec, _v, r) => padNote(f, sec, r),
  warmpad: (f, sec, _v, r) =>
    ensemble(
      f,
      sec,
      { voices: 6, spread: 0.006, cutoff: 1500, att: Math.min(0.5, sec / 3), rel: 0.6 },
      r
    ),
  strings: (f, sec, _v, r) =>
    ensemble(
      f,
      sec,
      { voices: 5, spread: 0.007, cutoff: 2600, att: Math.min(0.35, sec / 3), rel: 0.5 },
      r
    ),
  stacc: (f, sec, v, r) =>
    ensemble(
      f,
      Math.min(sec, 0.2),
      { voices: 4, spread: 0.006, cutoff: 1800 + 1800 * v, att: 0.006, rel: 0.08 },
      r
    ),
  supersaw: ens({ voices: 7, spread: 0.012, cutoff: 4200, att: 0.02, rel: 0.4 }),
  horn: (f, sec, _v, r) =>
    ensemble(
      f,
      sec,
      {
        voices: 3,
        spread: 0.004,
        cutoff: (u) => 700 + 1500 * Math.min(1, (u * sec) / 0.25),
        att: 0.06,
        rel: 0.25
      },
      r
    ),
  brass: (f, sec) => pair(f, sec, { lo: 500, hi: 3600, close: 0.12, q: 1.4 }, 1.004, 0.8),
  saw: (f, sec) =>
    mix(
      [
        synth(f, sec, {
          lo: 700,
          hi: 2400,
          close: 0.4,
          q: 0.8,
          bend: vibrato(0.004, 4.8, 0.35),
          rel: 0.15
        })
      ],
      [
        synth(f * 1.006, sec, {
          wave: "square",
          lo: 600,
          hi: 1800,
          close: 0.4,
          q: 0.7,
          bend: vibrato(0.004, 4.8, 0.35),
          rel: 0.15
        }),
        0.5
      ]
    ),
  sqlead: (f, sec) =>
    biquad(
      env(osc("pulse", f, sec, { duty: 0.25, bend: vibrato(0.008, 6, 0.18) }), 0.003, 0.04),
      "lp",
      5500
    ),
  chip: (f, sec) => env(osc("pulse", f, Math.min(sec, 0.25), { duty: 0.125 }), 0.001, 0.02),
  tri: (f, sec) => env(osc("tri", f, sec), 0.002, 0.02),
  clav: (f, sec, _v, r) =>
    biquad(
      biquad(ks(f, Math.min(sec, 0.25), { bright: 0.85, keep: 0.985 }, r), "hp", 300),
      "bp",
      1400,
      0.5
    ),
  cowbell: (f) =>
    decay(
      biquad(mix([osc("square", f, 0.4)], [osc("square", f * 1.48, 0.4), 0.7]), "bp", f * 1.6, 1.4),
      0.12
    ),
  flute: (f, sec, _v, r) => flute(f, sec, { breath: 0.1 }, r),
  dizi: (f, sec, _v, r) => flute(f, sec, { breath: 0.2, vib: 0.009 }, r),
  erhu: (f, sec, _v, r) => flute(f, sec, { breath: 0.06, vib: 0.012 }, r),
  bass: (f, sec) =>
    env(
      partials(
        f,
        sec,
        [
          [1, 1, 1.2],
          [2, 0.3, 0.5],
          [3, 0.12, 0.3]
        ],
        0.008
      ),
      0.008,
      0.08
    ),
  synbass: (f, sec) => synth(f, sec, { lo: 140, hi: 1100, close: 0.1, q: 2.2, rel: 0.03 }),
  sub808: (f, sec, _v, _r, from) => sub808(f, sec, { from: from ?? null, tau: 0.8 }),
  sinebass: (f, sec) => env(osc("sine", f, sec), 0.25, 0.6),
  synpluck: (f, sec) =>
    pair(f, Math.min(sec, 1.2), { lo: 250, hi: 3200, close: 0.11, q: 1.3, rel: 0.15 }, 1.005, 0.7),
  vibes: (f, sec) =>
    shape(
      partials(
        f,
        sec,
        [
          [1, 1, 1.6],
          [4, 0.25, 0.4],
          [10, 0.05, 0.1]
        ],
        0.003
      ),
      (_u, t) => 1 - 0.25 * (1 - Math.cos(TAU * 5.5 * t))
    ),
  lowstr: ens({ voices: 4, spread: 0.005, cutoff: 900, att: 0.3, rel: 0.5 })
};

/** Names that have no recipe of their own and play as the nearest family. */
const FALLBACK: Record<string, string> = {
  violins: "strings",
  violas: "strings",
  celli: "lowstr",
  basses: "lowstr",
  violin: "strings",
  trem: "strings"
};

export const isInstrument = (name: string): boolean => name in INSTRUMENTS || name in FALLBACK;
export function instrument(name: string): Instrument {
  return INSTRUMENTS[name] ?? INSTRUMENTS[FALLBACK[name] ?? ""] ?? epiano;
}

const kick = (f0 = 150, f1 = 46, tau = 0.17, len = 0.36): Sig =>
  mix([glide(f0, f1, len, tau)], [decay(biquad(noise(0.012, rng(7)), "hp", 2000), 0.004), 0.25]);

export const DRUMS: Record<string, Drum> = {
  kick: () => kick(),
  kick808: () => drive(glide(130, 48, 1.1, 0.42), 1.6),
  kicksoft: () => biquad(kick(120, 50, 0.12, 0.3), "lp", 1800),
  kickchip: () =>
    env(osc("square", 1, 0.12, { bend: (t) => 220 * Math.exp(-t / 0.025) + 40 }), 0.001, 0.03),
  snare: (r) =>
    mix([glide(230, 175, 0.12, 0.05)], [decay(biquad(noise(0.25, r), "hp", 1600), 0.1), 0.9]),
  snarelofi: (r) =>
    biquad(
      mix(
        [glide(210, 170, 0.1, 0.04)],
        [decay(biquad(noise(0.2, r), "bp", 2600, 0.7), 0.075), 1.1]
      ),
      "lp",
      5000
    ),
  snaregated: (r) =>
    shape(mix([glide(220, 170, 0.1, 0.06)], [biquad(noise(0.3, r), "hp", 1200), 0.8]), (_u, t) =>
      t < 0.22 ? Math.exp(-t / 0.4) : Math.max(0, 1 - (t - 0.22) / 0.01) * 0.6
    ),
  snarechip: (r) => decay(noise(0.12, r), 0.04),
  snarebig: (r) =>
    mix([glide(200, 150, 0.2, 0.08)], [decay(biquad(noise(0.5, r), "hp", 900), 0.2), 1]),
  clap: (r) =>
    shape(biquad(noise(0.2, r), "bp", 1300, 0.9), (_u, t) =>
      t < 0.03 ? (t % 0.01 < 0.004 ? 1 : 0.25) : Math.exp(-(t - 0.03) / 0.06)
    ),
  hat: (r) => decay(biquad(noise(0.06, r), "hp", 7000), 0.022),
  hat808: () => metal(0.08, 0.025),
  ohat: () => metal(0.4, 0.14),
  hatchip: (r) => decay(biquad(noise(0.03, r), "hp", 9000), 0.01),
  shaker: (r) =>
    shape(
      biquad(noise(0.08, r), "bp", 6500, 1.2),
      (_u, t) => Math.min(1, t / 0.015) * Math.exp(-t / 0.03)
    ),
  rim: () =>
    partials(
      1700,
      0.05,
      [
        [1, 1, 0.012],
        [2.3, 0.5, 0.008]
      ],
      0.0005
    ),
  woodblock: () =>
    partials(
      1050,
      0.12,
      [
        [1, 1, 0.04],
        [2.9, 0.3, 0.015]
      ],
      0.0005
    ),
  snap: (r) =>
    mix(
      [decay(biquad(noise(0.05, r), "bp", 2400, 3), 0.012)],
      [partials(1900, 0.04, [[1, 1, 0.01]]), 0.2]
    ),
  stomp: (r) =>
    mix([glide(110, 55, 0.3, 0.09)], [decay(biquad(noise(0.08, r), "lp", 700), 0.03), 0.7]),
  taiko: (r) =>
    mix(
      [glide(95, 58, 1.2, 0.38)],
      [decay(biquad(noise(0.3, r), "lp", 400), 0.09), 0.8],
      [decay(biquad(noise(0.01, r), "hp", 3000), 0.003), 0.2]
    ),
  tom: (r) =>
    mix([glide(160, 110, 0.5, 0.16)], [decay(biquad(noise(0.06, r), "lp", 1200), 0.02), 0.4]),
  frame: (r) =>
    mix([glide(120, 85, 0.35, 0.12)], [decay(biquad(noise(0.05, r), "bp", 900, 0.8), 0.02), 0.5]),
  crash: (r) => mix([decay(biquad(noise(2.2, r), "hp", 3500), 0.7)], [metal(2.2, 0.9, 4000), 0.6])
};

export function drum(name: string): Drum {
  return DRUMS[name] ?? DRUMS.snare!;
}
