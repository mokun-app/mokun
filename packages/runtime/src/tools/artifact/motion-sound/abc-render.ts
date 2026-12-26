// A score written for the film: the ABC text is parsed, fitted onto the scene times by its
// `!mark:name!` cues, performed on the instruments and rendered to a music track plus the sound design
// its cues ask for (a hit is an impact and a sub drop, a rise is a riser).
import { parseAbc, type AbcScore } from "./abc.js";
import { keyOf } from "./abc-source.js";
import { RATE, hashString, rng, samples, type Rand, type Sig } from "./dsp.js";
import { applyEdits, type EditSpan } from "./fx.js";
import { drum, instrument } from "./instruments.js";
import { GM_DRUMS, perform, type PerfNote, type Performance } from "./perform.js";
import type { Scene } from "./plan.js";
import { plate } from "./reverb.js";
import type { Hit } from "./sfx.js";
import type { KeyRef } from "./styles.js";
import { Track } from "./track.js";

/** What each drum kit plays for a General MIDI part; a part a kit lacks falls to the pop kit. */
const DRUM_KITS: Record<string, Record<string, string>> = {
  pop: { kick: "kick", snare: "snare", clap: "clap", hat: "hat", ohat: "ohat", tamb: "shaker" },
  acoustic: { kick: "kicksoft", snare: "snare", hat: "hat", ohat: "ohat", tamb: "shaker" },
  "808": { kick: "kick808", snare: "clap", hat: "hat808", tamb: "shaker" },
  cinematic: { kick: "taiko", snare: "snarebig", hat: "shaker", ohat: "crash", tom: "taiko" },
  lofi: {
    kick: "kicksoft",
    snare: "snarelofi",
    clap: "snap",
    hat: "hat",
    ohat: "ohat",
    tamb: "shaker"
  },
  gated: {
    kick: "kick",
    snare: "snaregated",
    clap: "snaregated",
    hat: "hat",
    ohat: "ohat",
    tamb: "shaker"
  },
  chip: {
    kick: "kickchip",
    snare: "snarechip",
    clap: "snarechip",
    hat: "hatchip",
    ohat: "hatchip",
    tamb: "hatchip"
  },
  folk: {
    kick: "stomp",
    snare: "snap",
    clap: "clap",
    hat: "shaker",
    ohat: "shaker",
    tom: "frame",
    rim: "woodblock",
    tamb: "shaker"
  }
};

/** Instruments a player shapes with a bow or breath, and the bus they play on. */
const SUSTAINED = new Set([
  "strings",
  "lowstr",
  "violin",
  "violins",
  "violas",
  "celli",
  "basses",
  "trem",
  "horn",
  "flute",
  "dizi",
  "erhu",
  "pad",
  "warmpad"
]);
const BASS_VOICES = new Set(["bass", "synbass", "sinebass", "sub808"]);

type ScoreBus = "keys" | "pad" | "drums" | "bass";
const busOf = (inst: string): ScoreBus =>
  SUSTAINED.has(inst) ? "pad" : BASS_VOICES.has(inst) ? "bass" : "keys";

/** The bow or breath eases in (slower when soft) and a long note swells and relaxes. */
function bow(sig: Sig, held: number, vel: number): void {
  const att = Math.min(0.16, Math.max(0.03, held * 0.2) * (1.3 - vel * 0.6)) * RATE;
  const hold = held * RATE;
  for (let i = 0; i < sig.length; i++) {
    const u = Math.min(1, i / Math.max(1, hold));
    const swell = held > 0.9 ? 0.86 + 0.14 * Math.sin(Math.PI * Math.min(1, u * 1.15)) : 1;
    sig[i]! *= Math.min(1, i / att) * swell;
  }
}

function renderNote(n: PerfNote, buses: Record<ScoreBus, Track>, r: Rand, duration: number): void {
  if (n.t >= duration) return;
  if (n.drums) {
    const part = GM_DRUMS[n.midi];
    if (!part) return;
    const name = DRUM_KITS[n.kit]?.[part] ?? DRUM_KITS.pop![part] ?? part;
    const pan = part === "hat" || part === "shaker" ? 0.25 : part === "ohat" ? -0.2 : 0;
    buses.drums.add(drum(name)(r, n.vel), n.t, 0.5 * Math.pow(n.vel, 1.3) * n.gain, pan);
    return;
  }
  const sustained = SUSTAINED.has(n.inst);
  const wanted = Math.max(0.12, n.off - n.t) + (sustained ? 0.35 : n.pedalled ? 0.6 : 0.25);
  const len = Math.min(wanted, duration - n.t + 0.05);
  const sig = instrument(n.inst)(440 * Math.pow(2, (n.midi - 69) / 12), len, n.vel, r);
  if (sustained) bow(sig, n.off - n.t, n.vel);
  const gain = 0.22 * Math.pow(n.vel, 1.6) * n.gain * (sustained ? 0.8 : 1);
  buses[busOf(n.inst)].add(sig, n.t, gain, n.melody ? 0.05 : (n.midi - 60) / 60);
}

/** How much of each bus goes to the room. */
const ROOM_SEND: Record<ScoreBus, number> = { keys: 0.17, pad: 0.19, drums: 0.045, bass: 0 };
/** Seconds over which the room tightens at the reveal. @provenance design */
const REVEAL_RAMP = 0.6;

/** Quiet before the reveal wants space (x1.5), the full band after it wants clarity. */
function roomCurve(n: number, reveal: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / RATE - reveal + REVEAL_RAMP) / REVEAL_RAMP;
    out[i] = x <= 0 ? 1.5 : x >= 1 ? 1 : 1.5 - 0.5 * x;
  }
  return out;
}

function withRoom(buses: Record<ScoreBus, Track>, n: number, reveal: number): Track {
  const out = new Track(n / RATE);
  const sendL = new Float32Array(n);
  const sendR = new Float32Array(n);
  const room = roomCurve(n, reveal);
  for (const [name, bus] of Object.entries(buses) as [ScoreBus, Track][]) {
    for (let i = 0; i < n; i++) {
      const w = ROOM_SEND[name] * room[i]!;
      out.L[i]! += bus.L[i]!;
      out.R[i]! += bus.R[i]!;
      sendL[i]! += bus.L[i]! * w;
      sendR[i]! += bus.R[i]! * w;
    }
  }
  plate(sendL, sendR, { preset: "hall", wet: 1 });
  for (let i = 0; i < n; i++) {
    out.L[i]! += sendL[i]!;
    out.R[i]! += sendR[i]!;
  }
  return out;
}

export interface ComposedMusic {
  music: Track;
  /** Sound design the score's cues ask for. */
  hits: Hit[];
  /** Last sound of the score, seconds. */
  end: number;
  key: KeyRef;
}

function sceneTimes(scenes: readonly Scene[]): Record<string, number> {
  const at: Record<string, number> = {};
  for (const s of scenes) at[s.id.replace(/^scene:/, "")] ??= s.at;
  return at;
}

function reportFit(
  score: AbcScore,
  perf: Performance,
  align: Record<string, number>,
  duration: number,
  warnings: string[]
): void {
  const marks = score.cues.filter((c) => c.type === "mark");
  const unmatched = marks.filter((c) => align[c.name] == null).map((c) => c.name);
  if (unmatched.length)
    warnings.push(`marks without a matching scene: ${[...new Set(unmatched)].join(", ")}`);
  if (marks.length && !perf.fit?.marks.length)
    warnings.push("no mark matched a scene — the score plays from the start at its written tempo");
  for (const s of perf.fit?.stretches ?? []) {
    if (Math.abs(s.bend) > 0.08) {
      warnings.push(
        `tempo ${s.from} to ${s.to} bends ${(s.bend * 100).toFixed(1)}% — add or remove a bar there`
      );
    }
  }
  if (perf.end > duration + 0.3)
    warnings.push(
      `the score runs to ${perf.end.toFixed(2)}s, past the film's end — it is faded out`
    );
}

/** The editor's moves and the hits and risers a score's cues ask for. */
function cueEffects(perf: Performance): { edits: EditSpan[]; hits: Hit[] } {
  const edits: EditSpan[] = [];
  const hits: Hit[] = [];
  for (const c of perf.cues) {
    if (c.type === "hit")
      hits.push({ name: "impact", at: c.at, gain: 0.9 }, { name: "subdrop", at: c.at, gain: 0.6 });
    else if (c.type === "rise")
      hits.push({ name: "riser", at: c.at, dur: Math.max(0.4, c.dur ?? 0), gain: 0.7 });
    else if (c.type === "filter" || c.type === "stop" || c.type === "stutter") {
      edits.push({ type: c.type, at: c.at, dur: c.dur ?? 0, step: c.step ?? 0 });
    }
  }
  return { edits, hits };
}

/** Parses, fits, performs and renders; null when the score has no notes. */
export function renderAbc(
  abc: string,
  scenes: readonly Scene[],
  duration: number,
  seed: string,
  warnings: string[]
): ComposedMusic | null {
  const score = parseAbc(abc);
  warnings.push(...score.warnings);
  if (!score.events.length) {
    warnings.push("the score has no notes");
    return null;
  }
  const times = sceneTimes(scenes);
  const align: Record<string, number> = {};
  for (const c of score.cues)
    if (c.type === "mark" && times[c.name] != null) align[c.name] = times[c.name]!;
  const perf = perform(score, {
    start: 0.05,
    seed: hashString(seed),
    align: Object.keys(align).length ? align : null
  });
  reportFit(score, perf, align, duration, warnings);
  const n = samples(duration);
  const mk = (): Track => new Track(duration);
  const buses: Record<ScoreBus, Track> = { keys: mk(), pad: mk(), drums: mk(), bass: mk() };
  const r = rng(`score:${seed}`);
  for (const note of perf.notes) renderNote(note, buses, r, duration);
  const reveal = perf.cues.find((c) => c.type === "hit")?.at ?? Infinity;
  const music = withRoom(buses, n, reveal);
  const { edits, hits } = cueEffects(perf);
  applyEdits(
    music.L,
    music.R,
    edits,
    perf.notes.map((x) => x.t)
  );
  return { music, hits, end: perf.end, key: keyOf(score.key) };
}
