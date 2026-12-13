// Effect kits: the same names re-voiced to live in the music's world. A chiptune film gets 8-bit blips,
// a cinematic one braams and booms, an organic one plucks and glockenspiel; `post` colours a whole kit.
import {
  biquad,
  decay,
  drive,
  glide,
  mix,
  noise,
  osc,
  peakTo,
  rng,
  shape,
  type Bend,
  type Rand,
  type Sig
} from "./dsp.js";
import { DRUMS, INSTRUMENTS, instrument } from "./instruments.js";
import { SFX, crush, keyFn, sweep, type Hit, type KeyFn, type SfxOut } from "./sfx.js";
import type { KeyRef, KitName } from "./styles.js";
import type { Track } from "./track.js";
import { ensemble } from "./voices.js";

type KitRecipe = (o: Hit, r: Rand, key: KeyFn) => Sig | SfxOut;
interface Kit {
  recipes: Readonly<Record<string, KitRecipe>>;
  post?: (x: Sig) => Sig;
}

const square = (f: number, sec: number, duty = 0.25, bend: Bend | null = null): Sig =>
  decay(osc("pulse", f, sec, { duty, bend }), sec * 0.6, 0.001);
const fall =
  (hi: number, lo: number, tau: number): Bend =>
  (t) =>
    hi * Math.exp(-t / tau) + lo;

const chipChime = (key: KeyFn): Sig =>
  peakTo(
    mix(
      ...[1, 3, 5, 8, 10, 12].map((d, i): [Sig, number, number] => [
        square(key(d, 5), 0.12),
        1,
        i * 0.07
      ])
    ),
    0.4
  );

const CHIP: Kit = {
  recipes: {
    pop: (_o, _r, key) =>
      peakTo(
        square(key(5, 5), 0.09, 0.25, (t) => 1 + Math.min(1, t / 0.03)),
        0.4
      ),
    tick: () => peakTo(square(1760, 0.025, 0.5), 0.3),
    click: () => peakTo(square(1200, 0.02, 0.5), 0.35),
    ding: (_o, _r, key) =>
      peakTo(mix([square(key(5, 6), 0.09)], [square(key(8, 6), 0.4), 1, 0.08]), 0.4),
    chime: (_o, _r, key) => chipChime(key),
    sparkle: (_o, _r, key) =>
      peakTo(
        mix(
          ...Array.from({ length: 8 }, (_, i): [Sig, number, number] => [
            square(key([1, 3, 5, 8][i % 4]!, 6 + (i > 3 ? 1 : 0)), 0.06, 0.125),
            1,
            i * 0.035
          ])
        ),
        0.3
      ),
    impact: (_o, r) =>
      peakTo(
        mix(
          [crush(decay(noise(0.5, r), 0.12), 6, 4)],
          [square(1, 0.5, 0.5, fall(160, 40, 0.12)), 0.9]
        ),
        0.8
      ),
    thud: () => peakTo(square(1, 0.18, 0.5, fall(140, 45, 0.05)), 0.6),
    boing: () =>
      peakTo(
        square(1, 0.4, 0.25, (t) => 300 + 500 * Math.abs(Math.sin(t * 18)) * Math.exp(-t / 0.2)),
        0.4
      ),
    count: (o) => {
      const dur = o.dur ?? 1.2;
      const parts = Array.from({ length: 18 }, (_, k): [Sig, number, number] => [
        square(1400 + 900 * (k / 18), 0.025, 0.5),
        0.6,
        (-Math.log2(1 - (k / 18) * 0.999) / 10) * dur
      ]);
      return peakTo(mix(...parts), 0.3);
    },
    riser: (o) => {
      const dur = o.dur ?? 0.8;
      const sweepUp: Bend = (t) => 200 * Math.pow(6, t / dur) * (1 + 0.03 * Math.sin(t * 60));
      return {
        sig: peakTo(
          shape(osc("pulse", 1, dur, { duty: 0.25, bend: sweepUp }), (u) => u * u),
          0.35
        ),
        lead: dur
      };
    }
  }
};

const LOFI: Kit = {
  recipes: {
    ding: (_o, r, key) => peakTo(instrument("rhodes")(key(1, 5), 1.6, 0.7, r), 0.4),
    chime: (_o, r, key) =>
      peakTo(
        mix(
          [instrument("rhodes")(key(1, 5), 1.6, 0.6, r)],
          [instrument("rhodes")(key(5, 5), 1.8, 0.7, r), 0.9, 0.13]
        ),
        0.42
      )
  },
  post: (x) => drive(biquad(x, "lp", 5200), 1.3)
};

const CINEMATIC: Kit = {
  recipes: {
    impact: (_o, r, key) =>
      peakTo(
        mix(
          [
            drive(
              ensemble(
                key(1, 2),
                1.8,
                {
                  voices: 5,
                  spread: 0.01,
                  cutoff: (u) => 300 + 2000 * Math.exp(-u * 4),
                  att: 0.01,
                  rel: 0.6
                },
                r
              ),
              1.5
            ),
            0.7
          ],
          [glide(80, 32, 1.6, 0.5)],
          [decay(biquad(noise(1.2, r), "hp", 3000), 0.5), 0.25]
        ),
        0.85
      ),
    thud: (_o, r) =>
      peakTo(
        mix([glide(90, 40, 0.6, 0.2)], [decay(biquad(noise(0.3, r), "lp", 600), 0.08), 0.6]),
        0.65
      ),
    whoosh: (o, r) => sweep(o.dur ?? 0.8, 250, 1800, 0.65, r, 0.5),
    riser: (o, r, key) => {
      const dur = o.dur ?? 1.2;
      const body = biquad(noise(dur, r), "bp", (u) => 300 + 4000 * u * u, 0.7);
      const strings = ensemble(
        key(1, 3),
        dur,
        { voices: 5, spread: 0.01, cutoff: (u) => 400 + 4000 * u, att: dur * 0.6, rel: 0.02 },
        r
      );
      const swell = shape(
        mix([body, 0.7], [strings, 0.6]),
        (u) => Math.pow(u, 1.8) * (u > 0.97 ? (1 - u) / 0.03 : 1)
      );
      return { sig: peakTo(swell, 0.45), lead: dur };
    },
    chime: (_o, r, key) =>
      peakTo(
        mix(
          [instrument("piano")(key(1, 4), 2.5, 0.7, r)],
          [INSTRUMENTS.glass!(key(5, 5), 2, 0.7, r), 0.6, 0.12]
        ),
        0.42
      ),
    ding: (_o, r, key) => peakTo(instrument("bell")(key(1, 5), 2, 0.7, r), 0.4)
  }
};

const ORGANIC: Kit = {
  recipes: {
    pop: (_o, r, key) => peakTo(instrument("pizz")(key(5, 5), 0.3, 0.7, r), 0.45),
    tick: (_o, r) => peakTo(DRUMS.woodblock!(r, 0.6), 0.25),
    ding: (_o, r, key) => peakTo(instrument("glock")(key(1, 6), 1.6, 0.7, r), 0.4),
    chime: (_o, r, key) =>
      peakTo(
        mix(
          ...[1, 3, 5, 8].map((d, i): [Sig, number, number] => [
            instrument("harp")(key(d, 5), 1.6, 0.6, r),
            1 - i * 0.1,
            i * 0.06
          ])
        ),
        0.42
      ),
    sparkle: (_o, r, key) =>
      peakTo(
        mix(
          ...Array.from({ length: 6 }, (_, i): [Sig, number, number] => [
            instrument("glock")(key([1, 3, 5, 8, 10][Math.floor(r() * 5)]!, 6), 0.5, 0.7, r),
            0.5,
            i * 0.05 + r() * 0.02
          ])
        ),
        0.3
      ),
    impact: (_o, r, key) =>
      peakTo(mix([DRUMS.taiko!(r, 0.9)], [glide(key(1, 2), key(1, 2) * 0.7, 1.2, 0.4), 0.6]), 0.85)
  }
};

const KITS: Record<KitName, Kit> = {
  clean: { recipes: {} },
  chip: CHIP,
  lofi: LOFI,
  cinematic: CINEMATIC,
  organic: ORGANIC
};

/** Renders every hit into `track` (mono sounds with their pan, stereo pairs hard left and right). */
export function renderSfx(kitName: KitName, k: KeyRef, hits: readonly Hit[], track: Track): void {
  const key = keyFn(k);
  const kit = KITS[kitName];
  hits.forEach((h, i) => {
    const recipe = kit.recipes[h.name] ?? SFX[h.name];
    if (!recipe) return;
    const r = rng(`${h.name}:${i}:${h.at}`);
    let out = recipe(h, r, key);
    if (out instanceof Float32Array) out = { sig: out, lead: 0 };
    let sig = out.sig;
    if (kit.post) sig = Array.isArray(sig) ? [kit.post(sig[0]), kit.post(sig[1])] : kit.post(sig);
    const g = h.gain ?? 1;
    const at = h.at - out.lead;
    if (Array.isArray(sig)) {
      track.add(sig[0], at, g, -1);
      track.add(sig[1], at, g, 1);
    } else track.add(sig, at, g, h.pan ?? 0);
  });
}
