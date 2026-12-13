// The mix: the music rendered per bus and levelled by section energy, the effects in the music's room,
// the buses summed, a gentle compressor, the master normalized to the target loudness and limited.
import { RATE, rng, samples, undb } from "./dsp.js";
import type { ComposedMusic } from "./abc-render.js";
import {
  applyGain,
  balanceLows,
  buildSweep,
  colourMaster,
  compress,
  highpass,
  limit,
  pump
} from "./fx.js";
import type { Plan, Section } from "./plan.js";
import { reverb } from "./reverb.js";
import { renderScore, type Buses } from "./score.js";
import { renderSfx } from "./sfx-kits.js";
import type { Hit } from "./sfx.js";
import type { KeyRef, KitName } from "./styles.js";
import { Track, loudness, peakOf, prefixSquares, stretchLevel } from "./track.js";

/**
 * Levels, all in the units named. The music sits at musicLufs alone, effects ride on top at effectsDb,
 * the master is normalized to masterLufs (where social feeds normalize) and limited at ceilingDb;
 * nothing under highpassHz survives because speakers cannot play it and limiters choke on it.
 * @provenance external — -14 LUFS is the common streaming and social-feed normalization target.
 */
export const LEVELS = {
  musicLufs: -18,
  effectsDb: -2,
  masterLufs: -14,
  ceilingDb: -1.5,
  highpassHz: 30
};

/** The most a sparse track may be pushed into the limiter when normalizing it up, in dB. @provenance design */
const MAX_LIMITER_PUSH_DB = 6;

/** How far a big hit dips the music (dB at gain 1): the hit reads bigger than the music around it. */
const DUCK_HITS: Record<string, number> = {
  impact: 6,
  stamp: 4,
  thud: 3,
  shutter: 2,
  hit: 2,
  subdrop: 3
};

/** Everything the mix needs to know about the film besides its audio. */
export interface Frame {
  duration: number;
  kit: KitName;
  key: KeyRef;
  /** [wet, size] of the room the effects and the music share. */
  room: readonly [number, number];
}

interface Automation {
  duration: number;
  drop: number | null;
  suck: number;
  end: number | null;
  ending: string;
}

const at = (sec: number): number => Math.round(sec * RATE);

/** Gain automation for the music: the breath before the drop, the ending, a dip under every big hit. */
export function automate(a: Automation, hits: readonly Hit[]): Float32Array {
  const n = samples(a.duration);
  const g = new Float32Array(n).fill(1);
  const ramp = (from: number, len: number, v0: number, v1: number): void => {
    const start = at(from);
    const m = at(len);
    for (let i = 0; i < m && start + i < n; i++) {
      if (start + i >= 0) g[start + i] = Math.min(g[start + i]!, v0 + (v1 - v0) * (i / m));
    }
  };
  const hold = (from: number, until: number, v: number): void => {
    for (let i = Math.max(0, at(from)); i < Math.min(n, at(until)); i++) g[i] = Math.min(g[i]!, v);
  };
  if (a.drop != null) {
    ramp(a.drop - a.suck, 0.03, 1, 0.03);
    hold(a.drop - a.suck + 0.03, a.drop - 0.003, 0.03);
  }
  if (a.end != null) {
    const len = a.ending === "stop" ? 0.02 : 0.012;
    ramp(a.end, len, 1, 0);
    hold(a.end + len, a.duration + 1, 0);
  }
  for (const h of hits) {
    const depth = DUCK_HITS[h.name];
    if (!depth) continue;
    const low = undb(-depth * Math.min(1.5, h.gain ?? 1));
    ramp(h.at - 0.01, 0.01, 1, low);
    hold(h.at, h.at + 0.08, low);
    ramp(h.at + 0.08, 0.3, low, 1);
  }
  return g;
}

/**
 * A fader ride by section energy, like a mixer pushing the chorus: 1.0 stays, each 0.1 below it is
 * -1.2 dB, eased over 50 ms at the cut. Without it the compressor and the loudness target level a
 * quiet verse and the drop to within a dB of each other and the film has no contour.
 */
function rideEnergy(t: Track, sections: readonly Section[], duration: number): void {
  const target = new Float32Array(t.n).fill(1);
  sections.forEach((s, i) => {
    const g = undb(-12 * (1 - Math.min(1, s.energy)));
    const to = Math.min(t.n, at(sections[i + 1]?.t ?? duration + 1));
    for (let j = Math.max(0, at(s.t)); j < to; j++) target[j] = g;
  });
  const k = Math.exp(-1 / (0.05 * RATE));
  let g = target[0] ?? 1;
  for (let i = 0; i < t.n; i++) {
    g = target[i]! + (g - target[i]!) * k;
    t.L[i]! *= g;
    t.R[i]! *= g;
  }
}

/** Fades in over 30 ms and, unless the ending cuts, fades out over the last `fade` seconds. */
function fades(t: Track, duration: number, fade: number): void {
  for (let i = 0; i < t.n; i++) {
    const s = i / RATE;
    const g = Math.min(1, s / 0.03, fade ? (duration - s) / fade : 1);
    t.L[i]! *= g;
    t.R[i]! *= g;
  }
}

const BUS_NAMES = ["pad", "bass", "drums", "keys", "arp", "lead", "fx"] as const;

/** The rule-based music: score into buses, pumped, summed in the style's room, shaped to the picture. */
export function renderRuleMusic(p: Plan, hits: readonly Hit[]): Track {
  const music = new Track(p.duration);
  const buses = Object.fromEntries(BUS_NAMES.map((k) => [k, new Track(p.duration)])) as Buses;
  const r = rng(`music:${p.style}:${p.seed}:${p.bpm}`);
  const { kicks } = renderScore(p, buses, r);
  pump(buses.pad, kicks, p.S.pump ?? 0, p.B);
  pump(buses.bass, kicks, 0.5, p.B, 0.35);
  for (const k of BUS_NAMES) music.addTrack(buses[k]);
  const [wet, size] = p.S.reverb ?? [0.12, 1];
  reverb(music.L, music.R, wet, size);
  if (p.drop != null) buildSweep(music, p.drop - 2 * 4 * p.B, p.drop - p.suck);
  rideEnergy(music, p.sections, p.duration);
  applyGain(music, automate(p, hits));
  fades(music, p.duration, p.end != null ? 0 : Math.min(1.2, p.duration * 0.1));
  colourMaster(p.S.master, music.L, music.R, r);
  balanceLows(music);
  return music;
}

/** A written score plays through its own cues; big hits still duck it and its tail fades out. */
export function finishComposedMusic(
  c: ComposedMusic,
  duration: number,
  hits: readonly Hit[]
): Track {
  const music = c.music;
  applyGain(music, automate({ duration, drop: null, suck: 0, end: null, ending: "ring" }, hits));
  if (c.end > duration - 0.3) {
    const f = Math.min(1.2, duration * 0.1);
    for (let i = 0; i < music.n; i++) {
      const g = Math.min(1, (duration - i / RATE) / f);
      music.L[i]! *= g;
      music.R[i]! *= g;
    }
  }
  balanceLows(music);
  return music;
}

/** Music at its level, effects in the same room on top, compressed, normalized, limited. */
export function masterMix(music: Track | null, hits: readonly Hit[], frame: Frame): Track {
  const fx = new Track(frame.duration);
  renderSfx(frame.kit, frame.key, hits, fx);
  const [wet, size] = frame.room;
  reverb(fx.L, fx.R, Math.max(0.08, wet * 0.6), size);
  const out = new Track(frame.duration);
  if (music) {
    const ml = loudness(music.L, music.R);
    if (Number.isFinite(ml)) music.scale(undb(LEVELS.musicLufs - ml));
    out.addTrack(music);
  }
  out.addTrack(fx, undb(LEVELS.effectsDb));
  if (peakOf(out) === 0) return out;
  highpass(out, LEVELS.highpassHz);
  compress(out, -16, 2.5);
  const ceiling = undb(LEVELS.ceilingDb);
  const l = loudness(out.L, out.R);
  if (Number.isFinite(l)) {
    const wanted = undb(LEVELS.masterLufs - l);
    const room = (ceiling * undb(MAX_LIMITER_PUSH_DB)) / Math.max(1e-9, peakOf(out));
    out.scale(Math.min(wanted, Math.max(room, 1e-9)));
  }
  limit(out, ceiling);
  return out;
}

/** Mean level in dB of the stretch each scene starts, until the next scene (the last runs to the end). */
export function sceneEnergy(out: Track, starts: readonly number[], duration: number): number[] {
  const acc: [Float64Array, Float64Array] = [prefixSquares(out.L), prefixSquares(out.R)];
  const edges = starts.length ? starts : [0];
  return edges.map((s, i) => stretchLevel(out, s, edges[i + 1] ?? duration, acc));
}
