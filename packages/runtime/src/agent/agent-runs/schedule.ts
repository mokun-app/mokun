/**
 * Schedule triggers of an agent definition: parsing and wall-clock timing.
 *
 * Times are local wall-clock in `timeZone` (default: the system zone). DST rule:
 * a local time that does not exist (spring forward) fires at the same elapsed
 * moment as the first valid time after the gap (02:30 becomes 03:30); a local
 * time that occurs twice (fall back) fires on its first pass only.
 */

import { DAY_MS, HOUR_MS, localToInstant, offsetAt } from "./schedule-clock.js";
import { cronNext, cronPrevious, parseCron, parseCronCached } from "./cron.js";

/**
 * One minute, as an hour's sixtieth.
 * @provenance derived
 */
const MINUTE_MS = HOUR_MS / 60;

export type ScheduleEvery = "hour" | "day" | "weekday" | "week" | "once" | "cron";
export type ScheduleDay = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface ScheduleTrigger {
  kind: "schedule";
  every: ScheduleEvery;
  /**
   * Local "HH:MM"; for `hour` it anchors the phase of the series. For `once` a
   * local "YYYY-MM-DDTHH:MM". Absent for `cron`.
   */
  at?: string;
  /** Five-field expression, only with `every: "cron"`. */
  cron?: string;
  /** Hour interval, whole hours 1..23 (default 1). Only with `every: "hour"`. */
  hours?: number;
  /** Weekdays for `every: "week"`. */
  days?: ScheduleDay[];
}

export type ScheduleParseResult =
  | { ok: true; trigger: ScheduleTrigger }
  | { ok: false; diagnostic: string };

export interface MissedOccurrence {
  /** The single occurrence to run now. */
  occurrence: Date;
  /** Older missed occurrences to record as skipped, oldest first. */
  skipped: Date[];
  /** More older occurrences existed than `skipped` lists. */
  truncated: boolean;
  /** `occurrence` is still worth running (see {@link slotIsFresh}); a stale one is only recorded as missed. */
  fresh: boolean;
}

/** File-format vocabulary, Sunday first to match `Date.getUTCDay`. */
const DAYS_SUNDAY_FIRST: readonly ScheduleDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const EVERY_VALUES: readonly ScheduleEvery[] = ["hour", "day", "weekday", "week", "once", "cron"];
const WORKDAYS: ReadonlySet<ScheduleDay> = new Set(["mon", "tue", "wed", "thu", "fri"]);
const AT_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ONCE_AT_RE = /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)$/;
/** @provenance design A 24-hour interval is written as `every: day`. */
const MAX_HOURS = 23;
/** @provenance cap Bounds the skipped list recorded for one catch-up; a longer outage only sets `truncated`. */
const MAX_LISTED_SKIPPED = 200;

export function parseScheduleTrigger(raw: unknown): ScheduleParseResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail("trigger must be a map");
  }
  const r = raw as Record<string, unknown>;
  if (r.kind !== "schedule") return fail(`kind must be "schedule"`);
  const every = EVERY_VALUES.find((v) => v === r.every);
  if (!every) return fail(`every must be one of ${EVERY_VALUES.join(", ")}`);
  if (every === "cron") return parseCronTrigger(r);
  const at = r.at === undefined && every === "hour" ? "00:00" : r.at;
  if (every === "once") return parseOnceTrigger(at);
  if (typeof at !== "string" || !AT_RE.test(at)) return fail(`at must be a "HH:MM" string`);
  if (r.cron !== undefined) return fail("cron is only valid with every: cron");
  const trigger: ScheduleTrigger = { kind: "schedule", every, at };
  const hoursError = applyHours(trigger, r.hours);
  if (hoursError) return fail(hoursError);
  const daysError = applyDays(trigger, r.days);
  if (daysError) return fail(daysError);
  return { ok: true, trigger };
}

function parseOnceTrigger(at: unknown): ScheduleParseResult {
  const raw = typeof at === "string" ? at : "";
  const match = ONCE_AT_RE.exec(raw);
  if (!match) return fail(`at must be a local "YYYY-MM-DDTHH:MM" for every: once`);
  const [, y, mo, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    return fail("at is not a calendar date");
  }
  return { ok: true, trigger: { kind: "schedule", every: "once", at: raw.replace(" ", "T") } };
}

function parseCronTrigger(r: Record<string, unknown>): ScheduleParseResult {
  if (r.at !== undefined || r.hours !== undefined || r.days !== undefined) {
    return fail("at, hours and days are not valid with every: cron");
  }
  if (typeof r.cron !== "string") return fail("cron must be a five-field expression");
  const parsed = parseCron(r.cron);
  if (!parsed.ok) return fail(parsed.reason);
  return {
    ok: true,
    trigger: { kind: "schedule", every: "cron", cron: r.cron.trim().replace(/\s+/g, " ") }
  };
}

function fail(diagnostic: string): ScheduleParseResult {
  return { ok: false, diagnostic: `schedule trigger: ${diagnostic}` };
}

function applyHours(trigger: ScheduleTrigger, hours: unknown): string | null {
  if (hours === undefined) return null;
  if (trigger.every !== "hour") return "hours is only valid with every: hour";
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) {
    return `hours must be a whole number from 1 to ${MAX_HOURS}`;
  }
  trigger.hours = hours;
  return null;
}

function applyDays(trigger: ScheduleTrigger, days: unknown): string | null {
  if (days === undefined && trigger.every !== "week") return null;
  if (trigger.every !== "week") return "days is only valid with every: week";
  if (!Array.isArray(days) || days.length === 0) return "days must list at least one weekday";
  const picked = new Set<ScheduleDay>();
  for (const d of days) {
    const day = DAYS_SUNDAY_FIRST.find((v) => v === d);
    if (!day) return `unknown day ${JSON.stringify(d)}`;
    picked.add(day);
  }
  trigger.days = DAYS_SUNDAY_FIRST.filter((d) => picked.has(d));
  return null;
}

/** First occurrence strictly after `after`, or null when the trigger cannot fire. */
export function nextOccurrence(
  trigger: ScheduleTrigger,
  after: Date,
  timeZone?: string
): Date | null {
  return occurrenceNear(trigger, after.getTime(), timeZone, 1);
}

/** Last occurrence at or before `atOrBefore`, or null. */
export function previousOccurrence(
  trigger: ScheduleTrigger,
  atOrBefore: Date,
  timeZone?: string
): Date | null {
  return occurrenceNear(trigger, atOrBefore.getTime(), timeZone, -1);
}

/**
 * A missed slot is worth running while it is nearer than the next regular
 * occurrence: `now - slot <= next - now`. Later it would run closer to the
 * following run than to its own time. A trigger with no later occurrence
 * (`once`, a spent cron) keeps its slot fresh.
 */
export function slotIsFresh(
  trigger: ScheduleTrigger,
  slot: Date,
  now: Date,
  timeZone?: string
): boolean {
  const following = trigger.every === "once" ? null : nextOccurrence(trigger, slot, timeZone);
  if (!following) return true;
  return now.getTime() - slot.getTime() <= following.getTime() - now.getTime();
}

/**
 * Catch-up after downtime: the most recent occurrence in (lastRunAt, now],
 * once; older ones come back as `skipped`. `fresh` says whether the most recent
 * one is still worth running. Without a previous run there is nothing to catch up.
 */
export function missedOccurrence(
  trigger: ScheduleTrigger,
  lastRunAt: Date | null,
  now: Date,
  timeZone?: string
): MissedOccurrence | null {
  if (!lastRunAt) return null;
  const latest = previousOccurrence(trigger, now, timeZone);
  if (!latest || latest.getTime() <= lastRunAt.getTime()) return null;
  const fresh = slotIsFresh(trigger, latest, now, timeZone);
  const skipped: Date[] = [];
  let cursor = latest;
  let truncated = false;
  while (trigger.every !== "once") {
    const older = previousOccurrence(trigger, new Date(cursor.getTime() - 1), timeZone);
    if (!older || older.getTime() <= lastRunAt.getTime()) break;
    if (skipped.length >= MAX_LISTED_SKIPPED) {
      truncated = true;
      break;
    }
    skipped.unshift(older);
    cursor = older;
  }
  return { occurrence: latest, skipped, truncated, fresh };
}

function occurrenceNear(
  trigger: ScheduleTrigger,
  refMs: number,
  timeZone: string | undefined,
  dir: 1 | -1
): Date | null {
  if (trigger.every === "week" && !trigger.days?.length) return null;
  if (trigger.every === "once" || trigger.every === "cron") {
    const ms = fixedKindInstant(trigger, refMs, timeZone, dir);
    return ms === null ? null : new Date(ms);
  }
  for (const ms of candidateInstants(trigger, refMs, timeZone, dir)) {
    if (dir > 0 ? ms > refMs : ms <= refMs) return new Date(ms);
  }
  return null;
}

/** `once` and `cron` triggers: they know their instants without candidate scanning. */
function fixedKindInstant(
  trigger: ScheduleTrigger,
  refMs: number,
  timeZone: string | undefined,
  dir: 1 | -1
): number | null {
  if (trigger.every === "once") {
    const [date = "", time = ""] = (trigger.at ?? "").split("T");
    const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
    const [hh, mm] = time.split(":").map(Number) as [number, number];
    const ms = localToInstant(Date.UTC(y, mo - 1, d, hh, mm), timeZone);
    return (dir > 0 ? ms > refMs : ms <= refMs) ? ms : null;
  }
  const source = trigger.cron ?? "";
  const expr = parseCronCached(source);
  if (!expr) return null;
  return dir > 0 ? cronNext(expr, refMs, timeZone) : cronPrevious(expr, refMs, timeZone);
}

/** Identity of a schedule trigger for the ledger's catch-up cursor. */
export function scheduleTriggerKey(trigger: ScheduleTrigger): string {
  const key = [
    trigger.every,
    trigger.at ?? "",
    trigger.hours ?? "",
    (trigger.days ?? []).join(",")
  ];
  return (trigger.cron ? [...key, trigger.cron] : key).join("|");
}

/** Candidate instants around `refMs`, ordered away from it in direction `dir`. */
function* candidateInstants(
  trigger: ScheduleTrigger,
  refMs: number,
  timeZone: string | undefined,
  dir: 1 | -1
): Generator<number> {
  const naiveRef = refMs + offsetAt(refMs, timeZone);
  const [hh, mm] = (trigger.at ?? "00:00").split(":").map(Number) as [number, number];
  const today = Math.floor(naiveRef / DAY_MS) * DAY_MS;
  const atMs = hh * HOUR_MS + mm * MINUTE_MS;
  if (trigger.every === "hour") {
    // Each local day restarts the series at `at` and runs it until the next day's `at`
    // (a 5-hour series from 08:00 gives 08, 13, 18, 23, 04, then 08 again).
    const step = (trigger.hours ?? 1) * HOUR_MS;
    const perDay = Math.ceil(DAY_MS / step);
    for (let j = -2; j <= 2; j++) {
      const base = today + (dir > 0 ? j : -j) * DAY_MS + atMs;
      for (let i = 0; i < perDay; i++) {
        yield localToInstant(base + (dir > 0 ? i : perDay - 1 - i) * step, timeZone);
      }
    }
    return;
  }
  for (let j = 0; j < 11; j++) {
    const dayMs = today + (dir > 0 ? j - 1 : 1 - j) * DAY_MS;
    if (runsOn(trigger, DAYS_SUNDAY_FIRST[new Date(dayMs).getUTCDay()]!)) {
      yield localToInstant(dayMs + atMs, timeZone);
    }
  }
}

function runsOn(trigger: ScheduleTrigger, day: ScheduleDay): boolean {
  if (trigger.every === "day") return true;
  if (trigger.every === "weekday") return WORKDAYS.has(day);
  return trigger.days?.includes(day) ?? false;
}
