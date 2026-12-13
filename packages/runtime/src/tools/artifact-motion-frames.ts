/**
 * What a film's sampled frames tell a machine: a first frame with nothing in it, a long stretch where
 * nothing changes, text that is cut off by its stage, laid over other text or covered by another
 * element. Pure functions of small grayscale thumbnails and DOM boxes (never glyph pixels or words),
 * so they read the same in every language. The in-page probe that produces the boxes is
 * `TEXT_BOXES_SCRIPT` (`artifact-motion-probe.ts`); a finding quotes its boxes in stage pixels
 * (`artifact-motion-geometry.ts`).
 */

import {
  boxSpan,
  frameName,
  pixelFrame,
  placedBox,
  type PixelFrame
} from "./artifact-motion-geometry.js";
import type { MotionFinding } from "./artifact-motion-source.js";

/** One text-bearing element at one time: the box of its own text, in viewport pixels. */
export interface TextBox {
  /** Stable per element across samples. */
  key: string;
  /** `tag#id.class` for the message. */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Product of the element's and its ancestors' opacity; 0 when hidden. */
  opacity: number;
  /** The area the stage lets show: the viewport cut by ancestors that clip their overflow. */
  clip: { x: number; y: number; w: number; h: number };
  /** Name of the opaque element drawn over the text's center, if any. */
  coveredBy: string | null;
  /** Keys of the boxes of the element's ancestors: one text block, never an overlap with them. */
  within?: string[];
  /** The element sits inside the page's stage element. */
  inStage?: boolean;
}

/** The page's stage: `[data-mokun-stage]`, else the largest fixed-size element that fills the viewport. Viewport pixels, after scaling. */
export interface StageBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Width and height the stylesheet declares in px; null when it declares none. */
  declared: { w: number; h: number } | null;
  /** The laid-out size in the stage's own pixels (before any scaling transform); null when unknown. */
  layout?: { w: number; h: number } | null;
  /** The stage or an ancestor is rotated, skewed or in perspective: its box is a projection, not a frame. */
  warped?: boolean;
}

/** An element the timeline animates the transform of while its stylesheet gives it another one. */
export interface ReplacedTransform {
  name: string;
  /** The stylesheet's `transform` value. */
  declared: string;
  /** The transform properties the timeline tweens (`scale`, `x` …). */
  props: string[];
  /** Declared components no tween covers (`translate`, `rotate`, `scale`, `perspective`): what the replacement loses. */
  lost?: string[];
}

/** One element's drawn state at one time: whether it is drawn at all and its effective opacity (own times ancestors'); null when a CSS animation drives it. */
export type PictureEntry = {
  name: string;
  shown: "visible" | "hidden" | "none";
  opacity: number;
} | null;

/** The picture state of a time reached by seeking back from the film's end. */
export interface RevisitedState {
  at: number;
  state: readonly PictureEntry[];
}

export interface FrameSample {
  /** Seconds into the film. */
  at: number;
  /** Grayscale thumbnail, row by row. */
  gray: Uint8Array;
  boxes: readonly TextBox[];
  stage?: StageBox | null;
  viewport?: { w: number; h: number };
  replaced?: readonly ReplacedTransform[];
  state?: readonly PictureEntry[];
}

/** Grid cells whose value moves by more than this between two frames count as changed (of 255); renders are deterministic, so one changed cell is a frame that moved. @provenance design */
const CELL_CHANGE_LEVELS = 6;
/** Cells away from the frame's most common value by more than this count as drawn. @provenance design */
const DRAWN_LEVELS = 10;
/** Drawn cells at most this many make a frame near-uniform. @provenance design */
const UNIFORM_DRAWN_CELLS = 10;
/** Text this opaque (own and ancestors') is visible to a reader. @provenance design */
const VISIBLE_OPACITY = 0.6;
/** A box that moved less than this many pixels between two samples is at rest. @provenance design */
const REST_PIXELS = 2;
/** Share of a text box inside what its stage lets show, below which it is cut off. @provenance design */
const CUT_OFF_SHARE = 0.85;
/** Share of a text box inside the stage element, below which it runs off the stage (a stage is the frame, so stricter than a clipped container). @provenance design */
const STAGE_CUT_OFF_SHARE = 0.95;
/** Relative difference between the rendered and the declared aspect of the stage from which it counts as distorted. @provenance design */
const STAGE_ASPECT_TOLERANCE = 0.02;
/** Share at or below which a box is parked off-stage (waiting for its scene), not cut off. @provenance design */
const PARKED_SHARE = 0.05;
/** Overlap of two text boxes, as a share of the smaller one, from which they collide. @provenance design */
const OVERLAP_SHARE = 0.25;
/** Findings of one kind a film reports. @provenance cap */
const MAX_PER_KIND = 3;
/** Seconds without change that make a stretch dead. @provenance design */
export const DEAD_STRETCH_SECONDS = 1.5;
/** Frames one film is sampled at: every half second up to 16 s, spread thinner beyond. @provenance cap */
export const MAX_MOTION_SAMPLES = 33;
/** Sample gaps a still span must cover when the samples are spread wider than `DEAD_STRETCH_SECONDS` resolves. @provenance design */
const COARSE_GAPS = 2;
/** Times a film is revisited at after seeking to its end: frame 0 and a few more of the sampled ones. @provenance cap */
const MAX_REVISITS = 6;
/** Opacity values that differ by more than this are a different picture. @provenance design */
const STATE_OPACITY_TOLERANCE = 0.05;
/** Seconds between samples when a film is short enough for it. @provenance design */
const SAMPLE_STEP_SECONDS = 0.5;

function changedCells(a: Uint8Array, b: Uint8Array): number {
  let changed = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (Math.abs(a[i]! - b[i]!) > CELL_CHANGE_LEVELS) changed += 1;
  }
  return changed;
}

/** True when the frame is (all but a few cells) one flat tone. */
export function isNearUniform(gray: Uint8Array): boolean {
  const counts = new Uint32Array(256);
  for (const value of gray) counts[value] = (counts[value] ?? 0) + 1;
  let mode = 0;
  for (let value = 1; value < 256; value += 1) if (counts[value]! > counts[mode]!) mode = value;
  let drawn = 0;
  for (const value of gray) if (Math.abs(value - mode) > DRAWN_LEVELS) drawn += 1;
  return drawn <= UNIFORM_DRAWN_CELLS;
}

const visibleText = (box: TextBox): boolean => box.opacity >= VISIBLE_OPACITY;

/** Frame 0 shows nothing: a flat frame and no visible text. */
export function blankFirstFrame(first: FrameSample | undefined): MotionFinding | null {
  if (!first || first.at > 0.001) return null;
  if (!isNearUniform(first.gray) || first.boxes.some(visibleText)) return null;
  return {
    code: "blank_first_frame",
    at: 0,
    line: "the first frame is empty — it is the poster and what a viewer sees first; show the opening state at time 0"
  };
}

/**
 * Shortest proven still span worth a finding: `DEAD_STRETCH_SECONDS`, or — when the samples are
 * spread wider than that resolves — two sample gaps (three identical samples in a row).
 */
export function deadStretchMinSpan(samples: readonly FrameSample[]): number {
  let gap = 0;
  for (let i = 1; i < samples.length; i += 1)
    gap = Math.max(gap, samples[i]!.at - samples[i - 1]!.at);
  return Math.max(DEAD_STRETCH_SECONDS, gap * COARSE_GAPS);
}

/**
 * Stretches where the picture does not change for at least `minSpan` seconds (default
 * `deadStretchMinSpan`: identical samples prove a still span only as wide as their spacing, so a
 * thinly sampled film reports longer stretches, never none). A hold that runs to the film's end is a
 * deliberate rest and is not reported; one that is the whole film is.
 */
export function deadStretches(
  samples: readonly FrameSample[],
  minSpan = deadStretchMinSpan(samples)
): MotionFinding[] {
  const out: MotionFinding[] = [];
  let start = 0;
  for (let i = 1; i <= samples.length; i += 1) {
    const still = i < samples.length && changedCells(samples[i - 1]!.gray, samples[i]!.gray) === 0;
    if (still) continue;
    const end = i - 1;
    const from = samples[start]!;
    const to = samples[end]!;
    const wholeFilm = start === 0 && end === samples.length - 1;
    if (
      end > start &&
      to.at - from.at >= minSpan - 1e-6 &&
      (wholeFilm || end < samples.length - 1)
    ) {
      out.push({
        code: "dead_stretch",
        at: from.at,
        line: wholeFilm
          ? `nothing changes in the whole film (${from.at}–${to.at} s)`
          : `nothing changes from ${from.at} to ${to.at} s — a viewer sees a frozen film`
      });
    }
    start = i;
  }
  return out.slice(0, MAX_PER_KIND);
}

const area = (box: { w: number; h: number }): number => Math.max(0, box.w) * Math.max(0, box.h);

function intersection(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const atRest = (box: TextBox, before: TextBox | undefined): boolean =>
  visibleText(box) &&
  before !== undefined &&
  Math.abs(before.opacity - box.opacity) < 0.05 &&
  Math.abs(before.x - box.x) <= REST_PIXELS &&
  Math.abs(before.y - box.y) <= REST_PIXELS &&
  Math.abs(before.w - box.w) <= REST_PIXELS &&
  Math.abs(before.h - box.h) <= REST_PIXELS;

const percent = (share: number): number => Math.round(share * 100);

/**
 * The stage whose laid-out box is not the aspect its stylesheet declares: a flex or grid parent
 * shrank it. A transform changes the rendered box and never the layout one, so the layout size is
 * compared (the rendered box only when the page gives no layout size).
 */
export function stageDistortion(samples: readonly FrameSample[]): MotionFinding | null {
  for (const { at, stage } of samples) {
    if (!stage?.declared) continue;
    const laid = stage.layout && stage.layout.w >= 1 && stage.layout.h >= 1 ? stage.layout : stage;
    if (laid.w < 1 || laid.h < 1) continue;
    const declared = stage.declared.w / stage.declared.h;
    if (Math.abs(laid.w / laid.h - declared) / declared <= STAGE_ASPECT_TOLERANCE) return null;
    const px = (box: { w: number; h: number }): string =>
      `${Math.round(box.w)}×${Math.round(box.h)}`;
    return {
      code: "stage_distorted",
      at,
      line: `${stage.name} is declared ${px(stage.declared)} but renders ${px(laid)} — a flex or grid parent shrank it; give the stage flex: none`
    };
  }
  return null;
}

type Report = (id: string, finding: MotionFinding) => void;

/** Findings about one box at rest: cut off by its container or the stage, or covered. */
function restingBoxFindings(
  box: TextBox,
  sample: FrameSample,
  frame: PixelFrame | null,
  report: Report
): void {
  const { at, stage } = sample;
  const shown = intersection(box, box.clip) / Math.max(1, area(box));
  if (shown > PARKED_SHARE && shown < CUT_OFF_SHARE) {
    report(`cut:${box.key}`, {
      code: "text_cut_off",
      at,
      line: `${box.name} is cut off by its stage (${percent(1 - shown)}% hidden) while at rest: ${placedBox(box, box.clip, frame)}; resize it or its container`
    });
  }
  const onStage = stage ? intersection(box, stage) / Math.max(1, area(box)) : 1;
  if (
    stage &&
    !stage.warped &&
    box.inStage &&
    onStage > PARKED_SHARE &&
    onStage < STAGE_CUT_OFF_SHARE
  ) {
    report(`cut:${box.key}`, {
      code: "text_cut_off",
      at,
      line: `${box.name} runs off the stage (${percent(1 - onStage)}% outside) while at rest: ${placedBox(box, stage, frame)}; move it inside the stage or shrink it`
    });
  }
  if (box.coveredBy) {
    report(`cover:${box.key}`, {
      code: "text_covered",
      at,
      line: `${box.name} is covered by ${box.coveredBy} while at rest: ${placedBox(box, null, frame)} — a decorative layer goes behind the content or gets pointer-events: none`
    });
  }
}

/** Findings about pairs of boxes at rest that lie over each other (a box and its own ancestors' text excepted). */
function overlapFindings(
  resting: readonly TextBox[],
  at: number,
  frame: PixelFrame | null,
  report: Report
): void {
  for (let a = 0; a < resting.length; a += 1) {
    for (let b = a + 1; b < resting.length; b += 1) {
      const first = resting[a]!;
      const second = resting[b]!;
      if (first.within?.includes(second.key) || second.within?.includes(first.key)) continue;
      const share = intersection(first, second) / Math.max(1, Math.min(area(first), area(second)));
      if (share < OVERLAP_SHARE) continue;
      report(`overlap:${first.key}:${second.key}`, {
        code: "text_overlap",
        at,
        line: `${first.name} and ${second.name} overlap by ${percent(share)}% while at rest: ${first.name} ${boxSpan(first, frame)}, ${second.name} ${boxSpan(second, frame)}${frameName(frame)} — separate them or stagger their scenes`
      });
    }
  }
}

/** Text that sits still and visible yet is cut off, overlaps other text or is covered; first time seen each. */
export function analyzeTextBoxes(samples: readonly FrameSample[]): MotionFinding[] {
  const seen = new Set<string>();
  const found: MotionFinding[] = [];
  const report: Report = (id, finding) => {
    if (seen.has(id)) return;
    seen.add(id);
    found.push(finding);
  };
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i]!;
    const before = new Map(samples[i - 1]!.boxes.map((box) => [box.key, box]));
    const resting = sample.boxes.filter((box) => atRest(box, before.get(box.key)));
    const frame = pixelFrame(sample.stage, sample.viewport);
    for (const box of resting) restingBoxFindings(box, sample, frame, report);
    overlapFindings(resting, sample.at, frame, report);
  }
  const perKind = new Map<string, number>();
  return found.filter((finding) => {
    const count = (perKind.get(finding.code) ?? 0) + 1;
    perKind.set(finding.code, count);
    return count <= MAX_PER_KIND;
  });
}

const LOST_PART: Record<string, string> = {
  translate: "translation (offset or centring)",
  rotate: "rotation or skew",
  scale: "scale",
  perspective: "perspective"
};

/** Elements whose stylesheet transform loses a component the timeline replaces (read from the first sample that has the scan). */
export function replacedTransformFindings(samples: readonly FrameSample[]): MotionFinding[] {
  const scan = samples.find((sample) => sample.replaced !== undefined)?.replaced ?? [];
  return scan.slice(0, MAX_PER_KIND).map(({ name, declared, props, lost }) => {
    const gone = (lost ?? []).map((part) => LOST_PART[part] ?? part).join(" and ");
    return {
      code: "transform_replaced",
      line: `${name} has transform: ${declared} in its CSS; the timeline animates its transform (${props.join(", ")}) and replaces it, so ${gone ? `its ${gone} is lost and it` : "it"} leaves its place — centre or place a wrapper and animate the inner element (or tween x / y yourself)`
    };
  });
}

/**
 * Times to sample a film of `seconds` at: every half second, spread thinner for a long film so the
 * count stays bounded; always frame 0 and the last moment.
 */
export function motionSampleTimes(seconds: number): number[] {
  const step = Math.max(SAMPLE_STEP_SECONDS, seconds / (MAX_MOTION_SAMPLES - 1));
  const times: number[] = [];
  for (let t = 0; t < seconds - 1e-6; t += step) times.push(Math.round(t * 1000) / 1000);
  times.push(Math.round(seconds * 1000) / 1000);
  return times;
}

/** The sampled times to revisit going backward: frame 0 and evenly spread others, never the last one, latest first. */
export function revisitTimes(sampled: readonly number[]): number[] {
  const candidates = sampled.slice(0, -1);
  if (candidates.length <= MAX_REVISITS) return [...candidates].reverse();
  const picked = new Set<number>();
  for (let i = 0; i < MAX_REVISITS; i += 1) {
    picked.add(candidates[Math.round((i * (candidates.length - 1)) / (MAX_REVISITS - 1))]!);
  }
  return [...picked].sort((a, b) => b - a);
}

const drawn = (entry: NonNullable<PictureEntry>): string =>
  entry.shown === "visible"
    ? `opacity ${Number(entry.opacity.toFixed(2))}`
    : entry.shown === "none"
      ? "display: none"
      : "visibility: hidden";

/** How much of the element a viewer sees: nothing when it is not drawn. */
const seen = (entry: NonNullable<PictureEntry>): number =>
  entry.shown === "visible" ? entry.opacity : 0;

function stateDifferences(
  forward: readonly PictureEntry[],
  back: readonly PictureEntry[]
): string[] {
  const out: string[] = [];
  for (let i = 0; i < Math.min(forward.length, back.length); i += 1) {
    const a = forward[i];
    const b = back[i];
    if (!a || !b || a.name !== b.name) continue;
    if (Math.abs(seen(a) - seen(b)) <= STATE_OPACITY_TOLERANCE) continue;
    out.push(`${a.name} is ${drawn(a)} playing forward but ${drawn(b)} after seeking back`);
  }
  return out;
}

/**
 * Times where the picture reached by seeking back from the film's end differs from the one reached
 * by playing forward: the timeline sets a value that seeking does not undo (`visibility`, `display`,
 * a class, a `tl.call` side effect), so a scrubber, a restart or the HTML export shows another film
 * than the video export does.
 */
export function scrubbedBackFindings(
  samples: readonly FrameSample[],
  revisited: readonly RevisitedState[]
): MotionFinding[] {
  const forward = new Map(samples.map((sample) => [sample.at, sample.state]));
  const out: MotionFinding[] = [];
  for (const { at, state } of [...revisited].sort((a, b) => a.at - b.at)) {
    const before = forward.get(at);
    if (!before) continue;
    const diffs = stateDifferences(before, state);
    if (diffs.length === 0) continue;
    out.push({
      code: "scrub_mismatch",
      at,
      line: `scrubbing back to ${at} s shows a different picture than playing to it: ${diffs.slice(0, 2).join("; ")}${diffs.length > 2 ? ` (+${diffs.length - 2} more)` : ""} — the timeline sets a value that seeking back does not undo (visibility, display, a class, a tl.call side effect); cut scenes by tweening opacity instead, which seeking restores`
    });
  }
  return out.slice(0, MAX_PER_KIND);
}
