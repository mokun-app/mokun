// The plan of a rule-based score: which style, key, tempo and motif, and for every scene a section with
// its energy. Producer's rules this follows: the cut and the downbeat are one frame; the big moment is
// preceded by a breath and lands on the tonic with the full band; the film ends on its sonic logo,
// ringing out, buttoned on a final hit, or stopped dead.
import { hashString } from "./dsp.js";
import {
  DEFAULT_STYLE,
  ENDINGS,
  MOTIFS,
  PRODUCTS,
  type Ending,
  type KitName,
  type Motif,
  type ScaleName,
  type Style
} from "./styles.js";
import { STYLES } from "./style-table.js";

export interface MusicRequest {
  style?: string;
  bpm?: number;
  drop?: string;
  ending?: string;
}

export interface Scene {
  id: string;
  at: number;
}

export interface Section {
  id: string;
  t: number;
  energy: number;
  voice: string;
  drop: boolean;
  outro: boolean;
}

export interface Plan {
  style: string;
  S: Style;
  seed: number;
  scale: ScaleName;
  root: number;
  loop: readonly number[];
  motif: Motif;
  bpm: number;
  /** An eighth note, a beat and a sixteenth, in seconds. */
  E: number;
  B: number;
  S16: number;
  /** Largest distance between a scene cut and the tempo grid, seconds. */
  gridError: number;
  sections: Section[];
  duration: number;
  drop: number | null;
  /** The breath before a drop, seconds. */
  suck: number;
  ending: Ending;
  end: number | null;
  swing: number;
  kit: KitName;
}

/** Tempo bounds a film can be asked for. @provenance design */
const BPM_LIMITS = [40, 240] as const;
/** How close, in seconds, a numeric drop time must be to a scene start to count as that scene. @provenance design */
const DROP_SNAP = 0.15;

/**
 * The tempo whose eighth-note grid sits closest to the scene cuts (a small pull toward the middle of the
 * style's range keeps it from drifting to an edge for a fraction of a millisecond).
 */
export function pickBpm(times: readonly number[], [lo, hi]: readonly [number, number]) {
  const cuts = times.filter((t) => t > 0.05);
  const mid = (lo + hi) / 2;
  let best = { bpm: mid, err: Infinity, max: 0 };
  for (let bpm = lo; bpm <= hi + 1e-9; bpm += 0.25) {
    const e = 30 / bpm;
    const offs = cuts.map((t) => Math.abs(t - Math.round(t / e) * e));
    const err = offs.reduce((s, x) => s + x * x, 0) + 1e-5 * Math.pow((bpm - mid) / (hi - lo), 2);
    if (err < best.err - 1e-12) best = { bpm, err, max: Math.max(0, ...offs) };
  }
  return best;
}

interface ResolvedStyle {
  S: Style;
  name: string;
}

/** `name`, `name:variant` or a product name (the seed picks one of its directions). */
export function resolveStyle(
  request: string | undefined,
  seed: number,
  warnings: string[]
): ResolvedStyle {
  let name = request ?? DEFAULT_STYLE;
  const product = PRODUCTS[name];
  if (product) name = product.styles[seed % product.styles.length]!;
  const [base = "", variant] = name.split(":");
  let S0 = STYLES[base];
  if (!S0) {
    warnings.push(`unknown music style "${base}" — using ${DEFAULT_STYLE}`);
    return resolveStyle(DEFAULT_STYLE, seed, warnings);
  }
  const extra = variant ? S0.variants?.[variant] : undefined;
  if (variant && !extra) warnings.push(`style "${base}" has no variant "${variant}"`);
  S0 = { ...S0, ...extra };
  return { S: S0, name: extra ? `${base}:${variant}` : base };
}

function sceneSections(scenes: readonly Scene[], E: number): { id: string; t: number }[] {
  const labels = scenes
    .filter((s) => Number.isFinite(s.at) && s.at >= 0)
    .map((s) => ({ id: s.id, t: s.at }))
    .sort((a, b) => a.t - b.t);
  if (!labels.length || labels[0]!.t > 0.05) labels.unshift({ id: "(start)", t: 0 });
  return labels.filter((s, i, a) => i === 0 || s.t - a[i - 1]!.t >= E);
}

/** The scene (or time) named by `drop`; a time between scenes becomes a section of its own. */
function findDrop(
  drop: string | undefined,
  sections: Section[],
  dur: number,
  warnings: string[]
): Section | null {
  if (drop == null || drop === "") return null;
  const want = Number(drop);
  const id = drop.replace(/^scene:/, "");
  const byId = sections.find((s) => s.id === id);
  const byTime = Number.isFinite(want)
    ? sections.find((s) => Math.abs(s.t - want) < DROP_SNAP)
    : undefined;
  let found = byId ?? byTime ?? null;
  if (!found && Number.isFinite(want) && want > 0 && want < dur) {
    found = { id: "(drop)", t: want, energy: 0, voice: "", drop: false, outro: false };
    sections.push(found);
    sections.sort((a, b) => a.t - b.t);
  }
  if (!found) warnings.push(`drop "${drop}" matches no scene — no drop`);
  else found.drop = true;
  return found;
}

/** Fader-style energy per section: a build toward the drop (or the end), a lull in the outro. */
function assignEnergy(sections: Section[], S: Style, ended: boolean, drop: Section | null): void {
  const k = sections.length;
  const floor = Math.min(1, S.floor ?? 0.3);
  const dropIdx = drop ? sections.indexOf(drop) : -1;
  sections.forEach((s, i) => {
    s.outro = !ended && k >= 3 && i === k - 1 && !s.drop;
    const mid = s.outro ? 0 : k > 2 ? i / (k - 2) : i / Math.max(1, k - 1);
    let e = s.outro ? 0.3 : floor + (1 - floor) * mid;
    if (dropIdx >= 0) {
      if (i < dropIdx) e = floor + (0.8 - floor) * (i / Math.max(1, dropIdx));
      else e = s.outro ? 0.3 : i === dropIdx ? 1 : 0.9;
    }
    s.energy = Math.min(1, Math.max(0, e));
    s.voice = S.leads[S.rotate ? i % S.leads.length : 0]!;
  });
}

export function planMusic(
  request: MusicRequest,
  scenes: readonly Scene[],
  duration: number,
  warnings: string[]
): Plan {
  const film = scenes.map((s) => s.id).join("|") || "film";
  const seed = hashString(`seed:${film}`);
  const { S, name } = resolveStyle(request.style, seed, warnings);
  let bpmWanted = request.bpm;
  if (bpmWanted != null && !(bpmWanted >= BPM_LIMITS[0] && bpmWanted <= BPM_LIMITS[1])) {
    warnings.push(
      `bpm ${bpmWanted} is outside ${BPM_LIMITS[0]}-${BPM_LIMITS[1]} — the style's tempo range is used`
    );
    bpmWanted = undefined;
  }
  const times = sceneSections(scenes, 0).map((s) => s.t);
  const fit =
    bpmWanted != null
      ? {
          bpm: bpmWanted,
          max: Math.max(
            0,
            ...times.map((t) => Math.abs(t - Math.round(t / (30 / bpmWanted)) * (30 / bpmWanted)))
          )
        }
      : pickBpm(times, S.bpm);
  const E = 30 / fit.bpm;
  const B = 60 / fit.bpm;
  const sections: Section[] = sceneSections(scenes, E).map((s) => ({
    ...s,
    energy: 0,
    voice: "",
    drop: false,
    outro: false
  }));
  const drop = findDrop(request.drop, sections, duration, warnings);
  const wantEnding = request.ending ?? "ring";
  let ending: Ending = "ring";
  if ((ENDINGS as readonly string[]).includes(wantEnding)) ending = wantEnding as Ending;
  else warnings.push(`unknown ending "${wantEnding}" — ring`);
  const k = sections.length;
  const end = ending === "ring" ? null : k >= 2 ? sections[k - 1]!.t : duration - B;
  assignEnergy(sections, S, ending !== "ring", drop);
  return {
    style: name,
    S,
    seed,
    scale: S.scale,
    root: S.roots[hashString(`${seed}:root`) % S.roots.length]!,
    loop: S.loops[hashString(`${seed}:loop`) % S.loops.length]!,
    motif: MOTIFS[hashString(`${film}:motif:`) % MOTIFS.length]!,
    bpm: fit.bpm,
    E,
    B,
    S16: 15 / fit.bpm,
    gridError: fit.max,
    sections,
    duration,
    drop: drop ? drop.t : null,
    suck: (S.suck ?? 1) * B,
    ending,
    end,
    swing: S.swing ?? 0.5,
    kit: S.kit
  };
}
