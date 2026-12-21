/**
 * Times of Takeout's HTML activity, read without a word list: the stamp is
 * localized text, with digits only or with a month word and a zone
 * abbreviation. Digit-only dates are assembled from their numbers, the day/month order taken
 * from the file's own values; a month written as a word goes to the engine's
 * date parser. Zone abbreviations are ambiguous, so numeric stamps are local
 * time, and a 12-hour marker written as a word cannot be read: the hour stays
 * as written.
 */
import { asciiDigits } from "../utils/text-utils.js";

const TIME = /(\d{1,2}):(\d{2})(?::(\d{2}))?/;
const SPACES = new RegExp("[\u00a0\u202f\u2009\u2007]", "g");
const TRAILING_ZONE = /\s+\p{L}+\.?$/u;

export interface Stamp {
  groups: number[];
  digits: string[];
  hms: [number, number, number];
  text: string;
}

export function normalizeStamp(raw: string): string {
  return asciiDigits(raw).replace(SPACES, " ").trim();
}

/** Whether a segment is a date-time: an h:mm(:ss) time plus three digit groups, or two and a word. */
export function isDateTime(raw: string): boolean {
  const text = normalizeStamp(raw);
  const time = TIME.exec(text);
  if (!time) return false;
  const rest = text.replace(TIME, " ");
  const groups = rest.match(/\d+/g)?.length ?? 0;
  return groups >= 3 || (groups === 2 && /\p{L}/u.test(rest));
}

function stampOf(raw: string): Stamp | undefined {
  const text = normalizeStamp(raw);
  const time = TIME.exec(text);
  if (!time) return undefined;
  const digits = text.replace(TIME, " ").match(/\d+/g) ?? [];
  return {
    groups: digits.map(Number),
    digits,
    hms: [Number(time[1]), Number(time[2]), Number(time[3] ?? 0)],
    text
  };
}

/** Whether the machine's own locale writes the day before the month. */
function localeDayFirst(): boolean {
  const parts = new Intl.DateTimeFormat().formatToParts(new Date(2001, 10, 25));
  const types = parts.map((part) => part.type);
  return types.indexOf("day") < types.indexOf("month");
}

/** Day first or month first, decided by the values of the file: a first group above 12 is a day. */
function dayFirstOf(stamps: readonly Stamp[]): boolean {
  const yearLast = stamps.filter((s) => s.groups.length === 3 && s.digits[2]!.length >= 4);
  if (yearLast.some((s) => (s.groups[0] as number) > 12)) return true;
  if (yearLast.some((s) => (s.groups[1] as number) > 12)) return false;
  return localeDayFirst();
}

function numericTime(stamp: Stamp, dayFirst: boolean): number | undefined {
  const [g0 = 0, g1 = 0, g2 = 0] = stamp.groups;
  const yearFirst = (stamp.digits[0] as string).length >= 4;
  const year = yearFirst ? g0 : g2;
  const month = yearFirst ? g1 : dayFirst ? g1 : g0;
  const day = yearFirst ? g2 : dayFirst ? g0 : g1;
  const [hour, minute, secs] = stamp.hms;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return undefined;
  const value = new Date(year, month - 1, day, hour, minute, secs).getTime();
  return Number.isFinite(value) ? value : undefined;
}

function wordedTime(text: string): number | undefined {
  for (const candidate of [text, text.replace(TRAILING_ZONE, "")]) {
    const parsed = Date.parse(candidate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * Epoch milliseconds of every stamp of one file, in the file's order. A stamp
 * that cannot be read takes the time of its older neighbour plus a
 * millisecond, so a newest-first file keeps its order instead of losing turns.
 */
export function resolveStampTimes(raws: readonly (string | undefined)[]): number[] {
  const stamps = raws.map((raw) => (raw === undefined ? undefined : stampOf(raw)));
  const dayFirst = dayFirstOf(stamps.filter((s): s is Stamp => s !== undefined));
  const times = stamps.map((stamp) => {
    if (!stamp) return undefined;
    return stamp.groups.length === 3 ? numericTime(stamp, dayFirst) : wordedTime(stamp.text);
  });
  const known = times.filter((t): t is number => t !== undefined);
  let older = known.length > 0 ? Math.min(...known) : 0;
  const out: number[] = [];
  for (let i = times.length - 1; i >= 0; i--) {
    const time = times[i];
    older = time ?? older + 1;
    out[i] = older;
  }
  return out;
}
