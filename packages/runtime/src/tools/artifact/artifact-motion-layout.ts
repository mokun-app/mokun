/**
 * What is wrong with the layout of a film's sampled frames: text at rest that is cut off, laid over
 * other text or covered, a stage shrunk out of its declared aspect, a stylesheet transform the
 * timeline replaces. Pure functions of the DOM boxes `artifact-motion-frames.ts` describes.
 */

import {
  boxSpan,
  frameName,
  pixelFrame,
  placedBox,
  type PixelFrame
} from "./artifact-motion-geometry.js";
import {
  MAX_PER_KIND,
  visibleText,
  type FrameSample,
  type TextBox
} from "./artifact-motion-frames.js";
import type { MotionFinding } from "./artifact-motion-source.js";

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
