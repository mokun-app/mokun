/**
 * The value axis' scale. `niceTicks` is the drawing's own (ticks over the data,
 * always including zero for bar-like charts). `officeAxis` follows Excel's
 * documented automatic scaling, so a chart read from an Office file gets the
 * bounds and steps PowerPoint shows when the chart part names none:
 *  - the axis starts at 0 when the data span is at least 1/6 of the largest
 *    value, else half a span below the smallest (mirrored for negative data);
 *  - the far end is the largest value plus 5 % of the data span;
 *  - the major unit is the smallest 1, 2 or 5 × 10ⁿ that gives at most ten
 *    intervals; both ends are rounded outward to a multiple of it.
 * An explicit `c:min`, `c:max`, `c:majorUnit` or `c:minorUnit` wins.
 */

import type { ChartSpec } from "./chart-spec.js";

/** Nice axis ticks covering [min, max] (always includes 0 for bar-like charts). */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) || 1;
    min -= pad;
    max += pad;
  }
  const rough = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  const first = Math.floor(min / step);
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9));
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) ticks.push(Math.round(i * step * 1e6) / 1e6);
  return ticks;
}

/**
 * Share of the data span added past the largest value.
 * @provenance external
 */
const HEADROOM = 0.05;
/**
 * Span / largest value from which the axis starts at zero.
 * @provenance external
 */
const ZERO_SHARE = 1 / 6;
/**
 * Most intervals an automatic major unit leaves between the axis ends.
 * @provenance prior
 */
const MAX_INTERVALS = 10;
/**
 * Most ticks (major or minor) one axis draws, whatever unit a file names.
 * @provenance cap
 */
const MAX_TICKS = 200;
/** The unit's decimal digits stay exact across the float steps (0.1 + 0.2). */
const exact = (n: number): number => Number(n.toPrecision(12));

export interface AxisBounds {
  min?: number;
  max?: number;
  major?: number;
  minor?: number;
}

export interface OfficeAxis {
  lo: number;
  hi: number;
  ticks: number[];
  /** Minor positions between the major ticks (none unless a minor unit is named). */
  minorTicks: number[];
}

/** Whether the series of the chart add up on top of each other. */
export const isStacked = (spec: ChartSpec): boolean =>
  spec.type === "stacked" || spec.area === "stacked";

/** The lowest and highest edge of the stacks, zero included. */
export function stackExtent(spec: ChartSpec): [number, number] {
  let min = 0;
  let max = 0;
  spec.categories.forEach((_, i) => {
    let pos = 0;
    let neg = 0;
    for (const s of spec.series) {
      const v = s.values[i]!;
      if (!Number.isFinite(v)) continue;
      if (v >= 0) pos += v;
      else neg += v;
    }
    max = Math.max(max, pos);
    min = Math.min(min, neg);
  });
  return [min, max];
}

/** The smallest value of a series and the largest, stacks added up; no zero forced into plain charts. */
export function dataExtent(spec: ChartSpec): [number, number] {
  if (isStacked(spec)) return stackExtent(spec);
  const values = spec.series.flatMap((s) => s.values.filter(Number.isFinite));
  return values.length > 0 ? [Math.min(...values), Math.max(...values)] : [0, 1];
}

/** The axis ends before rounding to a unit: Excel's automatic min and max for data spanning [min, max]. */
function automaticEnds(min: number, max: number): [number, number] {
  if (min === max)
    return min >= 0 ? [0, max > 0 ? max * (1 + HEADROOM) : 1] : [min * (1 + HEADROOM), 0];
  const span = max - min;
  const pad = HEADROOM * span;
  if (min >= 0) return [span / max >= ZERO_SHARE ? 0 : min - span / 2, max + pad];
  if (max <= 0) return [min - pad, span / -min >= ZERO_SHARE ? 0 : max + span / 2];
  return [min - pad, max + pad];
}

const floorTo = (value: number, unit: number): number =>
  exact(Math.floor(value / unit + 1e-9) * unit);
const ceilTo = (value: number, unit: number): number =>
  exact(Math.ceil(value / unit - 1e-9) * unit);

/** The smallest 1, 2 or 5 × 10ⁿ whose rounded-out axis over [lo, hi] has at most {@link MAX_INTERVALS} intervals. */
function automaticUnit(lo: number, hi: number): number {
  const span = Math.max(hi - lo, Number.EPSILON);
  const decade = Math.floor(Math.log10(span)) - 2;
  for (let n = decade; n < decade + 8; n++) {
    for (const base of [1, 2, 5]) {
      const unit = exact(base * 10 ** n);
      if (
        Math.round(ceilTo(hi, unit) / unit) - Math.round(floorTo(lo, unit) / unit) <=
        MAX_INTERVALS
      ) {
        return unit;
      }
    }
  }
  return span / MAX_INTERVALS;
}

function positions(lo: number, hi: number, unit: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= MAX_TICKS; i++) {
    const value = exact(lo + i * unit);
    if (value > hi + unit * 1e-9) break;
    out.push(value);
  }
  return out;
}

/** The axis over data spanning `extent`, with the bounds and units the chart part names. */
export function officeAxis(extent: readonly [number, number], bounds: AxisBounds): OfficeAxis {
  const [autoLo, autoHi] = automaticEnds(extent[0], extent[1]);
  const rawLo = bounds.min ?? autoLo;
  const rawHi = bounds.max ?? autoHi;
  const named = bounds.major !== undefined && bounds.major > 0 ? bounds.major : undefined;
  let unit = named ?? automaticUnit(rawLo, rawHi);
  if (named !== undefined && (rawHi - rawLo) / named > MAX_TICKS)
    unit = automaticUnit(rawLo, rawHi);
  const lo = bounds.min ?? floorTo(rawLo, unit);
  const hi = Math.max(bounds.max ?? ceilTo(rawHi, unit), exact(lo + unit));
  const ticks = positions(lo, hi, unit);
  const minor = bounds.minor !== undefined && bounds.minor > 0 ? bounds.minor : undefined;
  const minorTicks =
    minor === undefined || (hi - lo) / minor > MAX_TICKS
      ? []
      : positions(lo, hi, minor).filter(
          (value) => !ticks.some((tick) => Math.abs(tick - value) < minor * 1e-6)
        );
  return { lo, hi, ticks, minorTicks };
}
