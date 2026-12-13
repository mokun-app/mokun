// The motion sound plane: a deterministic synthesizer that turns what an animation page declares (its
// scenes, sound hits and music) into a stereo WAV. No samples, no network, no dependencies; the same
// input always gives the same bytes. The synthesis and the score composer are adapted from
// huashu-motion (MIT, Copyright (c) 2026 Huashu).
import { renderAbc } from "./abc-render.js";
import { RATE } from "./dsp.js";
import type { Track } from "./track.js";
import { finishComposedMusic, masterMix, renderRuleMusic, sceneEnergy, type Frame } from "./mix.js";
import { planMusic, type MusicRequest, type Scene } from "./plan.js";
import { SFX, SFX_NAMES, type Hit } from "./sfx.js";
import { encodeWav, resample } from "./wav.js";

export { LEVELS } from "./mix.js";
export { SFX_NAMES } from "./sfx.js";

export interface MotionSoundtrackInput {
  /** Film length in seconds. */
  duration: number;
  scenes: { id: string; at: number }[];
  sounds: { name: string; at: number; gain?: number; pan?: number }[];
  /** An ABC score, a built-in style with its structure, or no music. */
  score: { abc: string } | { style?: string; bpm?: number; drop?: string; ending?: string } | null;
  sampleRate?: number;
}

export interface MotionSoundtrack {
  wav: Buffer;
  /** Mean level in dB of the stretch from each scene (sorted by time) to the next; one entry per scene, or one for the whole film without scenes. */
  energy: number[];
  warnings: string[];
}

/** Longest film rendered, seconds; the working buffers are about a dozen stereo tracks of this length. @provenance cap */
const MAX_DURATION = 120;
/** Most sound hits rendered. @provenance cap */
const MAX_SOUNDS = 2000;
/** How far past the end a hit may sit and still sound its tail, seconds. @provenance design */
const HIT_GRACE = 0.5;
const RATE_LIMITS = [8000, 192000] as const;

const isScore = (s: MotionSoundtrackInput["score"]): s is { abc: string } =>
  s != null && typeof (s as { abc?: unknown }).abc === "string";

function cleanScenes(scenes: MotionSoundtrackInput["scenes"], duration: number): Scene[] {
  return scenes
    .filter(
      (s) => typeof s.id === "string" && Number.isFinite(s.at) && s.at >= 0 && s.at < duration
    )
    .map((s) => ({ id: s.id, at: s.at }))
    .sort((a, b) => a.at - b.at);
}

function cleanSounds(
  sounds: MotionSoundtrackInput["sounds"],
  duration: number,
  warnings: string[]
): Hit[] {
  const unknown = new Set<string>();
  const hits: Hit[] = [];
  for (const s of sounds.slice(0, MAX_SOUNDS)) {
    if (!(s.name in SFX)) {
      unknown.add(String(s.name));
      continue;
    }
    if (!Number.isFinite(s.at) || s.at > duration + HIT_GRACE) continue;
    const hit: Hit = { name: s.name, at: s.at };
    if (s.gain != null && Number.isFinite(s.gain) && s.gain >= 0) hit.gain = s.gain;
    if (s.pan != null && Number.isFinite(s.pan)) hit.pan = s.pan;
    hits.push(hit);
  }
  if (unknown.size)
    warnings.push(
      `unknown sound ${unknown.size > 1 ? "names" : "name"}: ${[...unknown].join(", ")} — available: ${SFX_NAMES.join(", ")}`
    );
  if (sounds.length > MAX_SOUNDS) warnings.push(`only the first ${MAX_SOUNDS} sounds are rendered`);
  return hits;
}

const SILENT_FRAME = (duration: number): Frame => ({
  duration,
  kit: "clean",
  key: { root: 60, scale: "major" },
  room: [0.12, 1]
});

/** The music of the film and the frame (kit, key, room) its effects share. */
function renderMusic(
  input: MotionSoundtrackInput,
  scenes: Scene[],
  duration: number,
  hits: Hit[],
  warnings: string[]
): { music: Track | null; frame: Frame; hits: Hit[] } {
  const score = input.score;
  if (score == null) return { music: null, frame: SILENT_FRAME(duration), hits };
  if (isScore(score)) {
    const film = scenes.map((s) => s.id).join("|");
    const composed = renderAbc(score.abc, scenes, duration, film, warnings);
    if (!composed) return { music: null, frame: SILENT_FRAME(duration), hits };
    const all = [...hits, ...composed.hits];
    const frame: Frame = { duration, kit: "cinematic", key: composed.key, room: [0.12, 1] };
    return { music: finishComposedMusic(composed, duration, all), frame, hits: all };
  }
  const request: MusicRequest = {};
  if (score.style != null) request.style = score.style;
  if (score.bpm != null) request.bpm = score.bpm;
  if (score.drop != null) request.drop = score.drop;
  if (score.ending != null) request.ending = score.ending;
  const plan = planMusic(request, scenes, duration, warnings);
  const frame: Frame = {
    duration,
    kit: plan.kit,
    key: { root: plan.root, scale: plan.scale },
    room: plan.S.reverb ?? [0.12, 1]
  };
  return { music: renderRuleMusic(plan, hits), frame, hits };
}

/** Renders the soundtrack of a film: music from the score, the named effects on their times, mixed and mastered. */
export function renderMotionSoundtrack(input: MotionSoundtrackInput): MotionSoundtrack {
  const warnings: string[] = [];
  let rate = input.sampleRate ?? RATE;
  if (!Number.isInteger(rate) || rate < RATE_LIMITS[0] || rate > RATE_LIMITS[1]) {
    warnings.push(`sample rate ${String(input.sampleRate)} is not supported — ${RATE} Hz is used`);
    rate = RATE;
  }
  let duration = input.duration;
  if (!(duration > 0)) {
    warnings.push("the film has no duration — the soundtrack is empty");
    return { wav: encodeWav(new Float32Array(0), new Float32Array(0), rate), energy: [], warnings };
  }
  if (duration > MAX_DURATION) {
    warnings.push(
      `the film is longer than ${MAX_DURATION} s — only the first ${MAX_DURATION} s get sound`
    );
    duration = MAX_DURATION;
  }
  const scenes = cleanScenes(Array.isArray(input.scenes) ? input.scenes : [], duration);
  const hits = cleanSounds(Array.isArray(input.sounds) ? input.sounds : [], duration, warnings);
  const rendered = renderMusic(input, scenes, duration, hits, warnings);
  const out = masterMix(rendered.music, rendered.hits, rendered.frame);
  const energy = sceneEnergy(
    out,
    scenes.map((s) => s.at),
    duration
  );
  const count = Math.round(duration * rate);
  const L = resample(out.L, rate, count);
  const R = resample(out.R, rate, count);
  return { wav: encodeWav(L, R, rate), energy, warnings };
}
