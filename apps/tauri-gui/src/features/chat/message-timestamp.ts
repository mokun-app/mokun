/**
 * Message footer timestamps: today → the clock alone, older → short date and
 * clock, both in the UI locale's own order, separators and hour cycle.
 * Milliseconds/seconds epochs are both accepted (the Swift formatter
 * normalizes the same way).
 */

import { formatLocale } from "../../domain/ui-locale.js";

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function formatMessageTimestamp(
  epoch: number,
  now: Date = new Date(),
  locale: string = formatLocale
): string {
  const ms = epoch > 1_000_000_000_000 ? epoch : epoch * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  const options: Intl.DateTimeFormatOptions = sameLocalDay(date, now)
    ? { timeStyle: "short" }
    : { dateStyle: "short", timeStyle: "short" };
  return new Intl.DateTimeFormat(locale, options).format(date);
}

const UNITS = [
  { unit: "hour", seconds: 3600 },
  { unit: "minute", seconds: 60 },
  { unit: "second", seconds: 1 }
] as const;

/**
 * "1h 5m", "5m", "15s" in the locale's narrow unit style: the two largest units, a zero
 * trailing unit dropped (Swift `ElapsedLabel`). `Intl.DurationFormat` is not in every
 * WebView2, so the units go through `Intl.NumberFormat`.
 */
export function elapsedLabel(totalSeconds: number, locale: string = formatLocale): string {
  let rest = Math.max(0, Math.floor(totalSeconds));
  const values = UNITS.map(({ unit, seconds }) => {
    const value = Math.floor(rest / seconds);
    rest -= value * seconds;
    return { unit, value };
  });
  const lead = values.findIndex(({ value }) => value > 0);
  if (lead < 0) return "";
  return values
    .slice(lead, lead + 2)
    .filter(({ value }) => value > 0)
    .map(({ unit, value }) =>
      new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(value)
    )
    .join(" ");
}

/** Generation duration between user submit and assistant commit (Swift `durationString`). */
export function durationString(
  from: number,
  to: number,
  locale: string = formatLocale
): string | null {
  const start = from > 1_000_000_000_000 ? from / 1000 : from;
  const end = to > 1_000_000_000_000 ? to / 1000 : to;
  const diff = end - start;
  if (!(diff > 1)) return null;
  return elapsedLabel(Math.round(diff), locale);
}

/**
 * Assistant footer clock — timestamp alone, or `9:05 AM · 15s` when a preceding
 * user turn supplies a measurable duration (Swift `assistantFooterTimestamp`).
 */
export function formatAssistantFooterTimestamp(
  messageCreatedAt: number,
  precedingUserCreatedAt: number | null | undefined,
  now: Date = new Date(),
  locale: string = formatLocale
): string {
  const base = formatMessageTimestamp(messageCreatedAt, now, locale);
  if (!base || precedingUserCreatedAt == null) return base;
  const duration = durationString(precedingUserCreatedAt, messageCreatedAt, locale);
  return duration ? `${base} · ${duration}` : base;
}
