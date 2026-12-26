/**
 * Five-field cron expressions (`minute hour day-of-month month day-of-week`)
 * for `every: cron` schedules: lists, ranges and steps, numbers only. Day of
 * week is 0-7 (0 and 7 are Sunday). Day matching follows Vixie cron / cronie: a
 * field that STARTS with `*` (a bare star or a star with a step) is "starred",
 * and when either of the two day fields is starred both must match (a starred
 * step in day-of-month plus a Monday means odd days that are Mondays); only when
 * neither is starred does a day match if either does.
 * Times are local wall-clock; the DST rule is the one of `schedule-clock.ts`.
 */

import { DAY_MS, localToInstant, offsetAt } from "./schedule-clock.js";

export interface CronExpr {
  minutes: readonly number[];
  hours: readonly number[];
  daysOfMonth: ReadonlySet<number>;
  months: ReadonlySet<number>;
  daysOfWeek: ReadonlySet<number>;
  /** The day-of-month / day-of-week field starts with `*` (Vixie's "starred" flag; a stepped star counts). */
  anyDayOfMonth: boolean;
  anyDayOfWeek: boolean;
}

export type CronParseResult = { ok: true; expr: CronExpr } | { ok: false; reason: string };

/**
 * 2921 days from 29 February 2096 to 2104 (2100 is no leap year), plus two days of margin.
 * @provenance derived
 */
const MAX_SEARCH_DAYS = 2923;

const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day of week", min: 0, max: 7 }
] as const;

const NUMBER = /^\d{1,2}$/;

function parseField(
  text: string,
  field: (typeof FIELDS)[number]
): { values: number[]; any: boolean } | string {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const [range = "", stepText, extra] = part.split("/");
    if (extra !== undefined || range === "") return `${field.name}: "${part}" is not valid`;
    const step = stepText === undefined ? 1 : Number(stepText);
    if (stepText !== undefined && (!NUMBER.test(stepText) || step < 1)) {
      return `${field.name}: step "${stepText}" is not valid`;
    }
    let from: number = field.min;
    let to: number = field.max;
    if (range !== "*") {
      const [a = "", b, more] = range.split("-");
      if (more !== undefined || !NUMBER.test(a) || (b !== undefined && !NUMBER.test(b))) {
        return `${field.name}: "${range}" is not valid`;
      }
      from = Number(a);
      to = b === undefined ? (stepText === undefined ? from : field.max) : Number(b);
    }
    if (from < field.min || to > field.max || from > to) {
      return `${field.name}: "${range}" is outside ${field.min}-${field.max}`;
    }
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return { values: [...values].sort((a, b) => a - b), any: text.startsWith("*") };
}

export function parseCron(source: string): CronParseResult {
  const parts = source.trim().split(/\s+/);
  if (parts.length !== FIELDS.length) {
    return {
      ok: false,
      reason: "cron needs five fields: minute hour day-of-month month day-of-week"
    };
  }
  const parsed = parts.map((text, i) => parseField(text, FIELDS[i]!));
  for (const p of parsed) if (typeof p === "string") return { ok: false, reason: p };
  const [minute, hour, dom, month, dow] = parsed as Array<{ values: number[]; any: boolean }>;
  const expr: CronExpr = {
    minutes: minute!.values,
    hours: hour!.values,
    daysOfMonth: new Set(dom!.values),
    months: new Set(month!.values),
    daysOfWeek: new Set(dow!.values.map((d) => d % 7)),
    anyDayOfMonth: dom!.any,
    anyDayOfWeek: dow!.any
  };
  if (cronNext(expr, new Date(0).getTime(), "UTC") === null) {
    return { ok: false, reason: "cron never fires (no such date)" };
  }
  return { ok: true, expr };
}

function dateMatches(expr: CronExpr, dayMs: number): boolean {
  const d = new Date(dayMs);
  if (!expr.months.has(d.getUTCMonth() + 1)) return false;
  const byMonthDay = expr.daysOfMonth.has(d.getUTCDate());
  const byWeekDay = expr.daysOfWeek.has(d.getUTCDay());
  if (expr.anyDayOfMonth || expr.anyDayOfWeek) return byMonthDay && byWeekDay;
  return byMonthDay || byWeekDay;
}

/** First instant strictly after `afterMs`, or null when none within the search window. */
export function cronNext(expr: CronExpr, afterMs: number, timeZone?: string): number | null {
  const today = Math.floor((afterMs + offsetAt(afterMs, timeZone)) / DAY_MS) * DAY_MS;
  for (let d = 0; d < MAX_SEARCH_DAYS; d++) {
    const day = today + d * DAY_MS;
    if (!dateMatches(expr, day)) continue;
    for (const h of expr.hours) {
      for (const m of expr.minutes) {
        const instant = localToInstant(day + (h * 60 + m) * 60_000, timeZone);
        if (instant > afterMs) return instant;
      }
    }
  }
  return null;
}

/** Last instant at or before `atOrBeforeMs`, or null. */
export function cronPrevious(
  expr: CronExpr,
  atOrBeforeMs: number,
  timeZone?: string
): number | null {
  const today = Math.floor((atOrBeforeMs + offsetAt(atOrBeforeMs, timeZone)) / DAY_MS) * DAY_MS;
  for (let d = 0; d < MAX_SEARCH_DAYS; d++) {
    const day = today - d * DAY_MS;
    if (!dateMatches(expr, day)) continue;
    for (const h of [...expr.hours].reverse()) {
      for (const m of [...expr.minutes].reverse()) {
        const instant = localToInstant(day + (h * 60 + m) * 60_000, timeZone);
        if (instant <= atOrBeforeMs) return instant;
      }
    }
  }
  return null;
}

/**
 * Parsed expressions kept for the scheduler's repeated lookups.
 * @provenance cap
 */
const CRON_CACHE_MAX = 256;
const cronCache = new Map<string, CronExpr | null>();

/** The parsed expression of a source text (null when invalid), least recently used dropped first. */
export function parseCronCached(source: string): CronExpr | null {
  if (cronCache.has(source)) {
    const hit = cronCache.get(source) ?? null;
    cronCache.delete(source);
    cronCache.set(source, hit);
    return hit;
  }
  const parsed = parseCron(source);
  const expr = parsed.ok ? parsed.expr : null;
  if (cronCache.size >= CRON_CACHE_MAX) {
    const oldest = cronCache.keys().next();
    if (!oldest.done) cronCache.delete(oldest.value);
  }
  cronCache.set(source, expr);
  return expr;
}
