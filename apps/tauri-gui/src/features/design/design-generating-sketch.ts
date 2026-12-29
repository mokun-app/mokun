/**
 * The drawing desk shown while a design page is being written: a sheet on
 * which page layouts are sketched, filled, annotated and morphed into the
 * next one, without ever blanking or resting. Pure: `sketchFrame(time, seed)`
 * turns a time into what to paint, so the view holds no animation state.
 * Layouts: `design-generating-compositions.ts`, stroke geometry:
 * `design-generating-outline.ts`, draw-on schedule: `design-generating-plan.ts`.
 * Mirrors Mac `DesignGeneratingSketch.swift`.
 */

import {
  TONE_FILL,
  type Guide,
  type PageKind,
  type SketchTone
} from "./design-generating-compositions.js";
import type { Point, Rect, SketchKind } from "./design-generating-outline.js";
import {
  MORPH_DURATION,
  SEGMENT_DURATION,
  after,
  before,
  clamp,
  ease,
  planFor,
  rideProgress,
  taskFor,
  type Plan
} from "./design-generating-plan.js";

export interface SketchItem {
  kind: SketchKind;
  rect: Rect;
  tone: SketchTone;
  /** Share of the outline drawn, 0…1. */
  draw: number;
  /** Share of the tone's fill shown, 0…1. */
  fill: number;
  alpha: number;
  /** -1…1; breathes a chart's line. */
  pulse: number;
  /** Highlight position across a text bar (-0.25…1.25). */
  shimmer: number;
}

export interface GuideMark {
  axis: Guide["axis"];
  position: number;
  extent: number;
  alpha: number;
}

export interface DimensionMark {
  label: string;
  from: Point;
  to: Point;
  alpha: number;
}

export interface SketchFrame {
  guides: GuideMark[];
  items: SketchItem[];
  dimensions: DimensionMark[];
}

/** How the sheet floats: all in pixels, `angle` in radians. */
export interface SheetFloat {
  offset: { width: number; height: number };
  angle: number;
  /** Depth shift the layers apply in proportion to how near they are. */
  parallax: { dx: number; dy: number };
}

/** Sheet width over height before the stage is measured (16:10). Mirrors Mac. @provenance design */
export const REFERENCE_ASPECT = 1.6;
/** A moment (s) in the first segment when the sketch is fully drawn, filled and annotated. Mirrors Mac. @provenance design */
export const RESTING_TIME = 9;

export interface Size {
  width: number;
  height: number;
}

/** The sheet inside a slot: about 80% of its width up to 960 px, its shape following the slot's. */
export function sheetSize(slot: Size): Size {
  if (slot.width <= 0 || slot.height <= 0) return { width: 0, height: 0 };
  const aspect = Math.max(1.3, Math.min(1.9, (slot.width * 0.8) / (slot.height * 0.72)));
  const width = Math.min(slot.width * 0.8, 960, slot.height * 0.72 * aspect);
  return { width, height: width / aspect };
}

/** Where the sheet sits in a slot: centred, a little high so the caption fits under it. */
export function sheetRect(slot: Size): Rect {
  const size = sheetSize(slot);
  return {
    x: (slot.width - size.width) / 2,
    y: (slot.height - size.height) / 2 - 16,
    width: size.width,
    height: size.height
  };
}

/** The sheet's slow bob, sway and depth shift; every layer reads the same clock. */
export function sheetFloat(time: number): SheetFloat {
  return {
    offset: { width: 1.2 * Math.sin(time * 0.25 + 1), height: 1.6 * Math.sin(time * 0.33) },
    angle: 0.0035 * Math.sin(time * 0.19 + 0.5),
    parallax: { dx: 4 * Math.sin(time * 0.14), dy: 3 * Math.cos(time * 0.17) }
  };
}

/**
 * `build` (0…1, from how much of the page is written) lets the draw-on of
 * later shapes wait for it; the clock still finishes every shape in time.
 */
export function sketchFrame(
  rawTime: number,
  seed: number,
  aspect: number = REFERENCE_ASPECT,
  build: number | null = null,
  kind: PageKind = "unknown"
): SketchFrame {
  const time = Math.max(0, rawTime);
  const segment = Math.floor(time / SEGMENT_DURATION);
  const u = time - segment * SEGMENT_DURATION;
  const plan = planFor(segment, seed, aspect, kind);
  return {
    guides: guideMarks(plan.previous?.guides ?? [], plan.current.guides, u),
    items: sketchItems(plan, u, build),
    dimensions: plan.current.dimensions.map((mark, index) => {
      const fadeIn = ease(clamp((u - 6.2 - 0.6 * index) / 1.1));
      const fadeOut = 1 - ease(clamp((u - (SEGMENT_DURATION - 1.8)) / 1.4));
      return { label: mark.label, from: mark.from, to: mark.to, alpha: fadeIn * fadeOut };
    })
  };
}

const fract = (value: number): number => value - Math.floor(value);

/** Rises from 0 to 1 and back over the part of a segment after the morph. */
const envelope = (u: number): number =>
  Math.sin(Math.PI * clamp((u - MORPH_DURATION) / (SEGMENT_DURATION - MORPH_DURATION)));

const morphProgress = (index: number, u: number): number =>
  ease(clamp((u - Math.min(index, 12) * 0.05) / MORPH_DURATION));

/** Overshoots once and settles at 1: a shape popping into place. */
const backOut = (x: number): number => {
  const c = 1.2;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

function sketchItems(plan: Plan, u: number, build: number | null): SketchItem[] {
  const time = plan.segment * SEGMENT_DURATION + u;
  const pulse = envelope(u) * Math.sin((time * 2 * Math.PI) / 6);
  const items: SketchItem[] = [];
  for (let index = 0; index < Math.max(plan.known, plan.current.primitives.length); index += 1) {
    const rect = geometry(index, plan, u);
    if (!rect) continue;
    const from = before(plan, index);
    const to = after(plan, index);
    const moved = morphProgress(index, u);
    const shimmer = fract(time * 0.2 - index * 0.11) * 1.5 - 0.25;
    const base = { rect, pulse, shimmer, draw: 1 };
    if (from && to) {
      const fillStart = 2.8 + Math.min(index, 14) * 0.2;
      const fill =
        u < fillStart
          ? TONE_FILL[from.tone] * (1 - moved)
          : TONE_FILL[to.tone] * ease(clamp((u - fillStart) / 1.1));
      const tone = u < fillStart ? from.tone : to.tone;
      if (from.kind === to.kind) {
        items.push({ ...base, kind: to.kind, tone, fill, alpha: 1 });
      } else {
        items.push({
          ...base,
          kind: from.kind,
          tone: from.tone,
          fill: TONE_FILL[from.tone] * (1 - moved),
          alpha: 1 - moved
        });
        items.push({ ...base, kind: to.kind, tone, fill, alpha: moved });
      }
    } else if (to) {
      const task = taskFor(plan, index);
      if (!task) continue;
      const draw = rideProgress(task, plan, u, build);
      const settled = clamp((draw - 0.7) / 0.3);
      const fill = TONE_FILL[to.tone] * ease(clamp((u - task.end + 0.4) / 0.9)) * settled;
      items.push({
        ...base,
        kind: to.kind,
        tone: to.tone,
        draw,
        fill,
        alpha: clamp((u - task.start) / 0.5)
      });
    } else if (from) {
      items.push({
        ...base,
        kind: from.kind,
        tone: from.tone,
        fill: TONE_FILL[from.tone],
        alpha: 1 - moved,
        pulse: 0
      });
    }
  }
  return items;
}

const scaleRect = (rect: Rect, factor: number): Rect => ({
  x: rect.x + (rect.width * (1 - factor)) / 2,
  y: rect.y + (rect.height * (1 - factor)) / 2,
  width: rect.width * factor,
  height: rect.height * factor
});

const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  width: a.width + (b.width - a.width) * t,
  height: a.height + (b.height - a.height) * t
});

/** Where a shape is at `u`: morphed, popped in, or folding away, plus its own idle drift. */
export function geometry(index: number, plan: Plan, u: number): Rect | null {
  const moved = morphProgress(index, u);
  const time = plan.segment * SEGMENT_DURATION + u;
  const from = before(plan, index);
  const to = after(plan, index);
  let rect: Rect;
  if (from && to) rect = lerpRect(from.rect, to.rect, moved);
  else if (to) {
    const start = taskFor(plan, index)?.start ?? 0;
    rect = scaleRect(to.rect, 0.9 + 0.1 * backOut(clamp((u - start) / 1.4)));
  } else if (from) {
    if (moved >= 1) return null;
    rect = scaleRect(from.rect, 1 - 0.35 * moved);
  } else return null;
  return {
    ...rect,
    x: rect.x + 0.0022 * Math.sin(time * (0.3 + 0.04 * (index % 5)) + 1.7 * index),
    y: rect.y + 0.0034 * Math.sin(time * (0.25 + 0.04 * (index % 4)) + 2.3 * index + 1)
  };
}

function guideMarks(previous: Guide[], current: Guide[], u: number): GuideMark[] {
  const moved = ease(clamp(u / MORPH_DURATION));
  const resting = 0.35 + 0.65 * Math.sin(Math.PI * clamp(u / SEGMENT_DURATION));
  const marks: GuideMark[] = [];
  for (let index = 0; index < Math.max(previous.length, current.length); index += 1) {
    const from = previous[index];
    const to = current[index];
    if (from && to && from.axis === to.axis) {
      marks.push({
        axis: to.axis,
        position: from.position + (to.position - from.position) * moved,
        extent: 1,
        alpha: resting
      });
    } else if (from && to) {
      marks.push({
        axis: from.axis,
        position: from.position,
        extent: 1,
        alpha: 0.35 * (1 - moved)
      });
      marks.push({ axis: to.axis, position: to.position, extent: 1, alpha: resting * moved });
    } else if (to) {
      const extent = ease(clamp((u - 0.2 - 0.2 * index) / 1.6));
      marks.push({ axis: to.axis, position: to.position, extent, alpha: resting });
    } else if (from && moved < 1) {
      marks.push({
        axis: from.axis,
        position: from.position,
        extent: 1,
        alpha: 0.35 * (1 - moved)
      });
    }
  }
  return marks;
}
