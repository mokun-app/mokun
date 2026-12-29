/**
 * When each new shape of a segment is drawn on. The schedule is a pure
 * function of the segment, so the sketch stays a pure function of time.
 * Mirrors Mac `DesignGeneratingPlan.swift`.
 */

import {
  type PageKind,
  COMPOSITIONS,
  type Composition,
  type Primitive
} from "./design-generating-compositions.js";
import { makeOutline, outlineLength } from "./design-generating-outline.js";

/** One composition's turn on the sheet (s); the next one's morph and first strokes overlap its end. Mirrors Mac. @provenance design */
export const SEGMENT_DURATION = 11;
/** Seconds a shape takes to morph into the next layout. Mirrors Mac. @provenance design */
export const MORPH_DURATION = 2.4;
/** Second of a segment at which the first new shape starts drawing. Mirrors Mac. @provenance design */
export const TASK_START = 0.8;
/** Second of a segment by which every new shape is drawn, leaving the rest for fills and the next morph. Mirrors Mac. @provenance design */
export const TASK_END = SEGMENT_DURATION - 2.6;
/** Smallest pause between two shapes' draw-on (s). Mirrors Mac. @provenance design */
export const TASK_GAP = 0.3;

export const clamp = (value: number): number => Math.max(0, Math.min(1, value));
export const sine = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * x);
export const ease = (x: number): number =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

/** One stretch of a segment in which a shape new to it is drawn on. */
export interface Task {
  index: number;
  /** Position among the shapes new to this segment. */
  ordinal: number;
  start: number;
  end: number;
}

/** A segment's compositions and the draw-on schedule over them. */
export interface Plan {
  segment: number;
  current: Composition;
  previous: Composition | null;
  tasks: Task[];
  /** Shapes that carried over from the previous composition. */
  known: number;
  appearing: number;
}

export function compositionAt(index: number, seed: number, kind: PageKind): Composition {
  const family = COMPOSITIONS[kind];
  const count = family.length;
  return family[(((index + seed) % count) + count) % count]!;
}

export const before = (plan: Plan, index: number): Primitive | undefined =>
  plan.previous?.primitives[index];
export const after = (plan: Plan, index: number): Primitive | undefined =>
  plan.current.primitives[index];
export const taskFor = (plan: Plan, index: number): Task | undefined =>
  plan.tasks.find((task) => task.index === index);

/** Plans kept before the cache is cleared; one per segment, seed and sheet shape. @provenance cap */
const PLAN_CACHE_LIMIT = 96;
const plans = new Map<string, Plan>();

export function planFor(
  segment: number,
  seed: number,
  aspect: number,
  kind: PageKind = "unknown"
): Plan {
  const key = `${segment}/${seed}/${kind}/${Math.trunc(aspect * 1000)}`;
  const cached = plans.get(key);
  if (cached) return cached;
  const made = makePlan(segment, seed, aspect, kind);
  if (plans.size > PLAN_CACHE_LIMIT) plans.clear();
  plans.set(key, made);
  return made;
}

/** The shapes new to a segment are drawn on in order at a hand's pace, unless there is too much to draw; the time left over becomes the gap between them. */
function makePlan(segment: number, seed: number, aspect: number, kind: PageKind): Plan {
  const current = compositionAt(segment, seed, kind);
  const previous = segment > 0 ? compositionAt(segment - 1, seed, kind) : null;
  const known = Math.min(previous?.primitives.length ?? 0, current.primitives.length);
  const order = current.primitives.map((_, index) => index).slice(known);
  const natural = order.map((index) => {
    const { kind, rect } = current.primitives[index]!;
    return Math.max(0.22, outlineLength(makeOutline(kind, rect, aspect)) / 1.7);
  });
  const budget = TASK_END - TASK_START;
  const total = natural.reduce((sum, value) => sum + value, 0);
  const scale = Math.min(
    1,
    (budget - TASK_GAP * Math.max(order.length - 1, 0)) / Math.max(total, 0.001)
  );
  const rides = natural.map((value) => value * scale);
  const gap =
    order.length > 1
      ? (budget - rides.reduce((sum, value) => sum + value, 0)) / (order.length - 1)
      : 0;
  let cursor = TASK_START;
  const tasks = order.map((index, position): Task => {
    const task = { index, ordinal: position, start: cursor, end: cursor + rides[position]! };
    cursor += rides[position]! + gap;
    return task;
  });
  return {
    segment,
    current,
    previous,
    tasks,
    known: previous?.primitives.length ?? 0,
    appearing: Math.max(0, current.primitives.length - (previous?.primitives.length ?? 0))
  };
}

/** Whether the written part of the page has reached a shape yet; the clock lets every shape through well before the segment is over. */
export function gate(ordinal: number, count: number, build: number | null, u: number): number {
  if (build === null) return 1;
  const share = (ordinal + 1) / count;
  const reached = clamp((0.35 + 0.65 * clamp(build) - share) / 0.12 + 0.5);
  const overdue = ease(clamp((u - 6) / 2));
  return Math.max(reached, overdue);
}

/** How far a new shape is drawn: the build gate and the stroke's ease. */
export function rideProgress(task: Task, plan: Plan, u: number, build: number | null): number {
  const window = clamp((u - task.start) / (task.end - task.start));
  return gate(task.ordinal, plan.appearing, build, u) * sine(window);
}
