/**
 * Local wall-clock arithmetic shared by every schedule kind. DST rule: a local
 * time that does not exist (spring forward) fires at the same elapsed moment as
 * the first valid time after the gap (02:30 becomes 03:30); a local time that
 * occurs twice (fall back) fires on its first pass only.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";

/** @provenance derived One hour in milliseconds. */
export const HOUR_MS = 3_600_000;
/** @provenance derived One calendar day of elapsed time. */
export const DAY_MS = 24 * HOUR_MS;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The IANA zone itself when this runtime knows it, else undefined (never throws). */
export function validTimeZone(timeZone: string | undefined): string | undefined {
  if (!timeZone) return undefined;
  if (formatters.has(timeZone)) return timeZone;
  try {
    formatterFor(timeZone);
    return timeZone;
  } catch (error) {
    noteSuppressedError("schedule-clock.zone", error, "probe");
    return undefined;
  }
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric"
    });
    formatters.set(timeZone, fmt);
  }
  return fmt;
}

/**
 * Zone offset in ms at an instant (local minus UTC). Without a zone the
 * process's current one answers through `Date`, which a formatter cached for
 * "the default" would freeze at its first use. Throws RangeError for an unknown zone.
 */
export function offsetAt(instantMs: number, timeZone: string | undefined): number {
  if (!timeZone) return -new Date(instantMs).getTimezoneOffset() * 60_000;
  const fmt = formatterFor(timeZone);
  const f: Record<string, number> = {};
  for (const p of fmt.formatToParts(instantMs)) {
    if (p.type !== "literal") f[p.type] = Number(p.value);
  }
  const wall = Date.UTC(f.year!, f.month! - 1, f.day, f.hour, f.minute, f.second);
  return wall - Math.floor(instantMs / 1000) * 1000;
}

/** Local wall-clock (as UTC fields) to an instant, applying the DST rule in the header. */
export function localToInstant(naiveMs: number, timeZone: string | undefined): number {
  const offBefore = offsetAt(naiveMs - DAY_MS, timeZone);
  const offAfter = offsetAt(naiveMs + DAY_MS, timeZone);
  const early = naiveMs - offBefore;
  if (offBefore === offAfter) return early;
  const late = naiveMs - offAfter;
  const earlyValid = offsetAt(early, timeZone) === offBefore;
  const lateValid = offsetAt(late, timeZone) === offAfter;
  if (earlyValid && lateValid) return Math.min(early, late);
  if (lateValid) return late;
  return early;
}
